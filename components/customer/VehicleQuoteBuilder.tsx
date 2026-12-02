'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { fetchApi, leadApi } from '@/lib/api';
import type { Lead, Vehicle } from '@/lib/types';
import { prepareQuotePhoto, quoteCents, quoteMoney, quotePdfUrl, type SavedVehicleQuote } from '@/lib/vehicle-quotes';
import { canUseTrade, type Appraisal } from '@/lib/appraisals';
import { VehicleQuoteHistory } from './VehicleQuoteHistory';

const field = 'block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm';
const button = 'inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold disabled:opacity-50';
type QuotePhoto = { name: string; data: string };
type PhotoKind = 'vehicle' | 'trade' | 'deposit';
const maxPhotos = { vehicle: 1, trade: 3, deposit: 2 };

export function VehicleQuoteBuilder({ vehicle }: { vehicle: Vehicle }) {
  const [customerMode, setCustomerMode] = useState<'none' | 'existing' | 'manual'>('none');
  const [search, setSearch] = useState(''), [matches, setMatches] = useState<Lead[]>([]), [selected, setSelected] = useState<Lead | null>(null);
  const [customer, setCustomer] = useState({ name: '', phone: '', email: '' });
  const [searchError, setSearchError] = useState(''), [searching, setSearching] = useState(false);
  const [appraisals, setAppraisals] = useState<Appraisal[]>([]), [tradeId, setTradeId] = useState('');
  const [tradeLoading, setTradeLoading] = useState(false), [tradeError, setTradeError] = useState('');
  const trade = appraisals.find(row => row._id === tradeId);
  const [depositEnabled, setDepositEnabled] = useState(false), [deposit, setDeposit] = useState({ amount: '', reference: '', received: false });
  const [inclusions, setInclusions] = useState<{ id: number; description: string; amount: string }[]>([]);
  const [photos, setPhotos] = useState<Record<PhotoKind, QuotePhoto[]>>({ vehicle: [], trade: [], deposit: [] });
  const [notes, setNotes] = useState(''), [photoBusy, setPhotoBusy] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [issued, setIssued] = useState<SavedVehicleQuote | null>(null), [showHistory, setShowHistory] = useState(false);
  const request = useRef<{ id: string; payload: string } | null>(null), inclusionId = useRef(0), running = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  useEffect(() => () => requestController.current?.abort(), []);

  const priceCents = Math.round(Number(vehicle.advertisedPrice) * 100);
  const priced = Number.isSafeInteger(priceCents) && priceCents > 0;
  const quotable = ['in stock', 'soft hold', 'demo', 'loaner'].includes(vehicle.status.toLowerCase().replace(/[-_]/g, ' '));
  const total = (() => {
    try { return priceCents + inclusions.reduce((sum, item) => sum + quoteCents(item.amount), 0) - (trade?.valuation?.amount_cents || 0) - (depositEnabled ? quoteCents(deposit.amount) : 0); }
    catch { return null; }
  })();

  useEffect(() => {
    setMatches([]); setSearchError(''); setSearching(false);
    if (customerMode !== 'existing' || selected || search.trim().length < 2) return;
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      leadApi.getLeads({ search: search.trim(), dealership: vehicle.rooftopName, limit: 8 }, { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setMatches(result.data || []); })
        .catch(reason => { if (!controller.signal.aborted) setSearchError(reason.message); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [customerMode, search, selected, vehicle.rooftopName]);

  useEffect(() => {
    setAppraisals([]); setTradeId(''); setTradeError(''); setTradeLoading(false);
    setPhotos(current => ({ ...current, trade: [] }));
    if (customerMode !== 'existing' || !selected) return;
    const controller = new AbortController();
    setTradeLoading(true);
    fetchApi<{ appraisals: Appraisal[] }>(`/leads/${encodeURIComponent(selected._id)}/workflows`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setAppraisals((result.data?.appraisals || []).filter(canUseTrade)); })
      .catch(reason => { if (!controller.signal.aborted) setTradeError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setTradeLoading(false); });
    return () => controller.abort();
  }, [customerMode, selected]);

  async function addPhotos(kind: PhotoKind, event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (!files.length || photoBusy) return;
    if (photos[kind].length + files.length > maxPhotos[kind]) { setError(`Choose up to ${maxPhotos[kind]} photos here.`); return; }
    setPhotoBusy(true); setError('');
    try {
      const prepared: QuotePhoto[] = [];
      for (const file of files) prepared.push({ name: file.name, data: await prepareQuotePhoto(file) });
      setPhotos(current => ({ ...current, [kind]: [...current[kind], ...prepared] }));
    } catch (reason) { setError((reason as Error).message); }
    finally { setPhotoBusy(false); }
  }

  function photoField(kind: PhotoKind, title: string) {
    return <div className="space-y-1 text-sm">
      <label className="font-semibold">{title}<input type="file" accept="image/*" multiple={maxPhotos[kind] > 1} disabled={photos[kind].length >= maxPhotos[kind]} className="mt-1 block max-w-full text-xs" onChange={event => void addPhotos(kind, event)} /></label>
      {photos[kind].map((photo, index) => <div key={index} className="flex items-center gap-2"><span className="min-w-0 truncate">{photo.name}</span><button type="button" className="min-h-11 text-xs font-bold text-red-700" onClick={() => setPhotos(current => ({ ...current, [kind]: current[kind].filter((_, i) => i !== index) }))}>Remove</button></div>)}
    </div>;
  }

  async function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || photoBusy || !priced || !quotable) return;
    setError('');
    const controller = new AbortController();
    try {
      if (customerMode === 'existing' && !selected) throw new Error('Choose a customer from the search results.');
      const payload = {
        expectedPriceCents: priceCents, leadId: customerMode === 'existing' ? selected?._id : undefined,
        customer: customerMode === 'manual' ? customer : undefined,
        trade: trade ? { appraisalId: trade._id, photos: photos.trade.map(photo => photo.data) } : undefined,
        deposit: depositEnabled ? { cents: quoteCents(deposit.amount), reference: deposit.reference, received: deposit.received, photos: photos.deposit.map(photo => photo.data) } : undefined,
        inclusions: inclusions.map(item => ({ description: item.description.trim(), cents: quoteCents(item.amount) })),
        notes, vehiclePhotos: photos.vehicle.map(photo => photo.data),
      };
      const serialized = JSON.stringify(payload);
      if (request.current?.payload !== serialized) request.current = { id: crypto.randomUUID(), payload: serialized };
      running.current = true; setBusy(true); requestController.current = controller;
      const result = await fetchApi<SavedVehicleQuote>(`/inventory/vehicles/${encodeURIComponent(vehicle._id)}/quotes`, {
        method: 'POST', body: JSON.stringify({ ...payload, requestId: request.current.id }), timeoutMs: 85000, signal: controller.signal,
      });
      if (!result.data) throw new Error('Unable to load the issued quote. Retry to recover it.');
      setIssued(result.data);
    } catch (reason) { if (!controller.signal.aborted) setError((reason as Error).message); }
    finally { running.current = false; if (!controller.signal.aborted) setBusy(false); }
  }

  return <section aria-label="Vehicle quote builder" className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl font-bold">{issued ? 'Quote ready' : 'Create Quote'}</h2><p className="text-sm text-slate-600">{vehicle.year} {vehicle.make} {vehicle.model} · {vehicle.stockNumber}</p></div></div>
    {issued ? <div className="space-y-3">
      <p role="status" className="text-sm text-emerald-800">{issued.reference} saved {issued.linked ? 'to the customer’s quote history' : 'with the stock unit'}.</p>
      <div className="flex flex-wrap gap-2"><a className={button} href={quotePdfUrl(issued.id)} target="_blank" rel="noopener">Open PDF</a><a className={button} href={quotePdfUrl(issued.id, true)}>Download PDF</a><button type="button" className={button} onClick={() => { request.current = null; setIssued(null); }}>Create another quote</button></div>
      <iframe title="Vehicle quote PDF preview" src={quotePdfUrl(issued.id)} className="h-[58vh] min-h-64 w-full rounded-lg border bg-slate-50" />
    </div> : <form onSubmit={generate} className="space-y-4">
      {!priced && <p role="status" className="text-sm text-amber-800">Add an advertised price to the stock record before generating a quote.</p>}
      {!quotable && <p role="status" className="text-sm text-amber-800">This stock unit is unavailable for quoting.</p>}
      <fieldset disabled={busy || photoBusy} className="space-y-4">
        <section className="space-y-2 rounded-xl border border-slate-200 p-3"><h3 className="font-semibold">Vehicle details</h3>
          <p className="text-sm">{[vehicle.variant, vehicle.colour, vehicle.transmission, vehicle.fuel, vehicle.category].filter(Boolean).join(' · ')}</p>
          <p className="text-sm text-slate-600">{[/^[A-HJ-NPR-Z0-9]{17}$/i.test(vehicle.vin) ? `VIN ${vehicle.vin}` : '', vehicle.rego ? `Rego ${vehicle.rego}` : ''].filter(Boolean).join(' · ')}</p>
          <p className="text-sm font-bold">Advertised price {priced ? quoteMoney(priceCents) : 'unavailable'}</p>
          {photoField('vehicle', 'Upload a vehicle photo (optional)')}
        </section>
        <section className="space-y-2 rounded-xl border border-slate-200 p-3"><h3 className="font-semibold">Customer</h3>
          <label className="text-sm">Prepare for<select className={field} value={customerMode} onChange={event => { setCustomerMode(event.target.value as typeof customerMode); setSelected(null); }}><option value="none">No customer</option><option value="existing">Link to Customer 360</option><option value="manual">Enter details without linking</option></select></label>
          {customerMode === 'existing' && (selected ? <div className="flex flex-wrap items-center gap-2 text-sm"><strong>{selected.name}</strong><button type="button" className={button} onClick={() => setSelected(null)}>Change customer</button></div> : <div className="space-y-2">
            <label className="text-sm">Search customers at {vehicle.rooftopName}<input className={field} value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, phone or email" /></label>
            {searchError && <p role="alert" className="text-sm text-red-700">{searchError}</p>}{searching && <p role="status" className="text-sm">Searching…</p>}
            {!searching && !searchError && search.trim().length >= 2 && matches.length === 0 && <p className="text-sm text-slate-600">No matching customers.</p>}
            {matches.map(match => <button type="button" key={match._id} className={`${button} mr-2`} onClick={() => setSelected(match)}>{match.name}{match.phone ? ` · ${match.phone}` : ''}</button>)}
          </div>)}
          {customerMode === 'manual' && <div className="grid gap-2 sm:grid-cols-3">{(['name','phone','email'] as const).map(key => <label key={key} className="text-sm capitalize">{key}<input className={field} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} maxLength={key === 'phone' ? 50 : key === 'email' ? 254 : 200} value={customer[key]} onChange={event => setCustomer({ ...customer, [key]: event.target.value })} /></label>)}</div>}
        </section>
        <section className="space-y-2 rounded-xl border border-slate-200 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Inclusions and extras</h3><button type="button" className={button} disabled={inclusions.length >= 8} onClick={() => setInclusions([...inclusions, { id: ++inclusionId.current, description: '', amount: '' }])}>Add item</button></div>
          {inclusions.map(item => <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
            <label className="col-span-2 text-sm sm:col-span-1">Description<input className={field} required maxLength={120} value={item.description} onChange={event => setInclusions(inclusions.map(row => row.id === item.id ? { ...row, description: event.target.value } : row))} /></label>
            <label className="text-sm">Amount (AUD)<input className={field} inputMode="decimal" placeholder="Included" value={item.amount} onChange={event => setInclusions(inclusions.map(row => row.id === item.id ? { ...row, amount: event.target.value } : row))} /></label>
            <button type="button" className={button} onClick={() => setInclusions(inclusions.filter(row => row.id !== item.id))} aria-label={`Remove ${item.description || 'item'}`}>Remove</button>
          </div>)}
        </section>
        <section className="space-y-2 rounded-xl border border-slate-200 p-3"><h3 className="font-semibold">Trade-in</h3>
          {!selected ? <p className="text-sm text-slate-600">Select a Customer 360 profile to use one of its approved trade-ins.</p> : <>
            <label className="text-sm">Approved appraisal<select className={field} disabled={tradeLoading} value={tradeId} onChange={event => { setTradeId(event.target.value); setPhotos(current => ({ ...current, trade: [] })); }}><option value="">No trade-in</option>
              {appraisals.map(row => <option key={row._id} value={row._id}>{[row.rego || row.vin, row.make, row.model, quoteMoney(row.valuation!.amount_cents)].filter(Boolean).join(' · ')}</option>)}
            </select></label>
            {tradeLoading && <p role="status" className="text-sm">Loading approved appraisals…</p>}
            {tradeError && <p role="alert" className="text-sm text-red-700">{tradeError}</p>}
            {!tradeLoading && !tradeError && !appraisals.length && <p className="text-sm text-slate-600">This customer has no approved trade-ins.</p>}
            {trade && <><p className="text-sm font-semibold">Approved allowance {quoteMoney(trade.valuation!.amount_cents)}</p>{photoField('trade', 'Trade-in photos')}</>}
          </>}
        </section>
        <section className="space-y-2 rounded-xl border border-slate-200 p-3"><label className="flex min-h-11 items-center gap-2 font-semibold"><input type="checkbox" checked={depositEnabled} onChange={event => setDepositEnabled(event.target.checked)} />Add deposit</label>
          {depositEnabled && <><div className="grid gap-2 sm:grid-cols-2"><label className="text-sm">Deposit (AUD)<input className={field} inputMode="decimal" value={deposit.amount} onChange={event => setDeposit({ ...deposit, amount: event.target.value })} /></label><label className="text-sm">Receipt reference (private)<input className={field} maxLength={100} value={deposit.reference} onChange={event => setDeposit({ ...deposit, reference: event.target.value })} /></label></div>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={deposit.received} onChange={event => setDeposit({ ...deposit, received: event.target.checked })} />Deposit received</label>
            {photoField('deposit', 'Deposit receipt photos (private)')}
          </>}
        </section>
        <label className="block text-sm font-semibold">Customer-facing notes<textarea className={`${field} py-2`} rows={3} maxLength={850} value={notes} onChange={event => setNotes(event.target.value)} /></label>
      </fieldset>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-blue-50 p-3">
        <p className="font-bold">Balance payable {total !== null && priced ? quoteMoney(total) : '—'}</p>
        <button type="submit" className={`${button} bg-blue-800 text-white`} disabled={!priced || !quotable || busy || photoBusy || total === null || total < 0 || (customerMode === 'existing' && !selected)}>{busy ? 'Generating PDF…' : photoBusy ? 'Preparing photos…' : 'Generate and preview PDF'}</button>
      </div>
      {total !== null && total < 0 && <p className="text-sm text-red-700">Trade-in allowance and deposit cannot exceed the quote total.</p>}
    </form>}
    <button type="button" className={button} onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Hide saved stock quotes' : 'Show saved stock quotes'}</button>
    {showHistory && <VehicleQuoteHistory id={vehicle._id} scope="vehicle" />}
  </section>;
}
