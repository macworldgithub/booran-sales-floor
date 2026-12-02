'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchApi, leadApi } from '@/lib/api';
import { Appraisal, uploadInspection } from '@/lib/appraisals';
import { prepareQuotePhoto } from '@/lib/vehicle-quotes';
import type { Lead } from '@/lib/types';
import { RooftopOptions } from '@/components/ui/RooftopOptions';

const field = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900';
const button = 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';
const labels = { front: 'Front three-quarter', left: 'Left side', rear: 'Rear', right: 'Right side', interior: 'Interior', odometer: 'Odometer', damage: 'Damage close-up', tyres: 'Tyres' };
type Angle = keyof typeof labels;
type Photo = { id: string; name: string; condition?: string; suggestion?: string };
type Shot = { section: Angle; notes: string; photos: Photo[] };
const fields = { rego: 'Registration', vin: 'VIN', year: 'Year', make: 'Make', model: 'Model', variant: 'Variant', colour: 'Colour', transmission: 'Transmission', fuel: 'Fuel', odometer: 'Odometer (km)' };
type VehicleField = keyof typeof fields;
const blankVehicle = { rego: '', vin: '', year: '', make: '', model: '', variant: '', colour: '', transmission: '', fuel: '', odometer: '' };
type Lookup = Omit<Partial<Appraisal>, 'year' | 'odometer'> & { year?: number; odometer?: number; warnings?: string[]; source?: string };

export function NewTradeIn({ rooftop, initialLeadId, onSaved }: { rooftop: string; initialLeadId?: string; onSaved: (id: string) => void }) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [search, setSearch] = useState(''), [matches, setMatches] = useState<Lead[]>([]);
  const [newCustomer, setNewCustomer] = useState(false);
  const [customer, setCustomer] = useState({ customer_name: '', customer_phone: '', customer_email: '', dealership_name: rooftop === 'All Locations' ? '' : rooftop });
  const [vehicle, setVehicle] = useState(blankVehicle), [state, setState] = useState('VIC');
  const [lookup, setLookup] = useState<Lookup | null>(null), [ppsr, setPpsr] = useState<Appraisal['ppsr']>();
  const [shots, setShots] = useState<Shot[]>(() => (Object.keys(labels) as Angle[]).map(section => ({ section, photos: [], notes: '' })));
  const [step, setStep] = useState(0), [angle, setAngle] = useState(0);
  const [notes, setNotes] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const requestId = useRef('');
  const shot = shots[angle];
  const base = `/leads/${encodeURIComponent(lead?._id || '')}/appraisals`;
  useEffect(() => {
    if (!initialLeadId) return;
    const controller = new AbortController();
    setBusy(true);
    leadApi.getLead(initialLeadId, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && result.data) { setLead(result.data); setStep(1); }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [initialLeadId]);
  useEffect(() => {
    if (lead || newCustomer || search.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      leadApi.getLeads({ rooftop, search, limit: 12 }, { signal: controller.signal })
        .then(result => setMatches(result.data || []))
        .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [lead, newCustomer, rooftop, search]);
  async function run(operation: () => Promise<void>) {
    setBusy(true); setError('');
    try { await operation(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  const setShot = (change: Partial<Shot>) => setShots(previous => previous.map((item, index) => index === angle ? { ...item, ...change } : item));
  async function checkPpsr(vin: string) {
    const result = await fetchApi<Appraisal['ppsr']>(`${base}/check-vehicle`, { method: 'POST', body: JSON.stringify({ vin }) });
    setPpsr(result.data);
  }
  async function lookUp(byVin: boolean) {
    const query = new URLSearchParams({ state, rooftop: lead?.dealership_name || rooftop, leadId: lead?._id || '', tradeIn: 'true',
      ...(byVin ? { vin: vehicle.vin } : { rego: vehicle.rego }) });
    const result = await fetchApi<Lookup>(`/vehicle-lookup?${query}`);
    if (!result.data) throw new Error('No registry record found. Confirm the vehicle details manually.');
    const data = result.data;
    setLookup(data); setPpsr(undefined);
    setVehicle(previous => {
      const next = { ...previous };
      for (const key of Object.keys(fields) as VehicleField[]) if (data[key] != null && data[key] !== '') next[key] = String(data[key]);
      return next;
    });
    if (data.vin) await checkPpsr(data.vin);
  }
  async function capture(file: File) {
    const data = await prepareQuotePhoto(file);
    const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
    const photo = await uploadInspection(lead!._id, new File([bytes], `${shot.section}.jpg`, { type: 'image/jpeg' }));
    setShot({ photos: [...shot.photos, photo] });
    try {
      const result = await fetchApi<{ notes: string; condition: string }>(`${base}/damage-suggestion`, {
        method: 'POST', body: JSON.stringify({ photoId: photo.id }),
      });
      if (result.data) setShot({ photos: [...shot.photos, { ...photo, condition: result.data.condition, suggestion: result.data.notes }] });
    } catch {
      setError('Photo saved. AI analysis is unavailable for this photo. Add condition notes below.');
    }
  }
  async function submit() {
    if (!notes.trim() && !shots.some(item => item.photos.some(photo => photo.suggestion) || item.notes.trim())) {
      throw new Error('Review the photos and add condition notes before submitting.');
    }
    requestId.current ||= crypto.randomUUID();
    const result = await fetchApi<Appraisal>(base, { method: 'POST', body: JSON.stringify({
      ...vehicle, year: Number(vehicle.year), odometer: Number(vehicle.odometer),
      notes, submitForValuation: true, requestId: requestId.current,
      walkaround: shots.map(item => ({ section: item.section, notes: item.notes,
        condition: item.photos.some(photo => photo.condition === 'damage') ? 'damage' : item.photos.some(photo => photo.condition === 'clear') ? 'clear' : 'unchecked',
        photoIds: item.photos.map(photo => photo.id) })),
    }) });
    if (!result.data) throw new Error('Unable to confirm the submission. Retry to recover it.');
    onSaved(result.data._id);
  }
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="text-xl font-bold">New Trade-In</h2>
    <p className="text-sm text-slate-600">{['1 of 4 · Customer', '2 of 4 · Vehicle details', '3 of 4 · Walk-around', '4 of 4 · Review and submit'][step]}</p>
    <fieldset disabled={busy} className="space-y-3">
      {step === 0 && <>
        {lead ? <p><strong>{lead.customer_name}</strong> · {lead.dealership_name}</p> : <>
          <div className="flex gap-2"><button type="button" className="rounded border px-3 py-2" aria-pressed={!newCustomer} onClick={() => setNewCustomer(false)}>Existing customer</button><button type="button" className="rounded border px-3 py-2" aria-pressed={newCustomer} onClick={() => setNewCustomer(true)}>New customer</button></div>
          {newCustomer ? <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void run(async () => {
            const result = await leadApi.createLead({ ...customer, source: 'Walk-in Showroom' });
            if (!result.data) throw new Error('Unable to create the customer.');
            setLead(result.data); setStep(1);
          }); }}>
            <label>Name<input className={field} value={customer.customer_name} onChange={event => setCustomer({ ...customer, customer_name: event.target.value })} required /></label>
            <label>Mobile<input className={field} type="tel" value={customer.customer_phone} onChange={event => setCustomer({ ...customer, customer_phone: event.target.value })} required /></label>
            <label>Email<input className={field} type="email" value={customer.customer_email} onChange={event => setCustomer({ ...customer, customer_email: event.target.value })} /></label>
            <label>Dealership<select className={field} required value={customer.dealership_name} onChange={event => setCustomer({ ...customer, dealership_name: event.target.value })}><option value="">Select dealership</option><RooftopOptions /></select></label>
            <button className={button}>Create customer and continue</button>
          </form> : <>
            <label className="block">Find a customer<input className={field} value={search} onChange={event => { setSearch(event.target.value); setMatches([]); }} placeholder="Name, phone or email" /></label>
            <div className="grid gap-2 sm:grid-cols-2">{matches.map(row => <button className="rounded-lg border p-3 text-left" type="button" key={row._id} onClick={() => { setLead(row); setStep(1); }}>{row.customer_name} · {row.dealership_name}</button>)}</div>
          </>}
        </>}
        {lead && <div className="flex gap-2"><button className={button} type="button" onClick={() => setStep(1)}>Continue</button><button type="button" className="underline" onClick={() => { setLead(null); setShots(shots.map(item => ({ ...item, photos: [], notes: '' }))); setPpsr(undefined); setNotes(''); requestId.current = ''; }}>Change customer</button></div>}
      </>}
      {step === 1 && <form className="space-y-3" onSubmit={event => { event.preventDefault(); setError(''); setStep(2); }}>
        <div className="grid gap-2 sm:grid-cols-3">
          <label>State<select className={field} value={state} onChange={event => setState(event.target.value)}>{['VIC','NSW','QLD','SA','WA','TAS','NT','ACT'].map(value => <option key={value}>{value}</option>)}</select></label>
          {(Object.keys(fields) as VehicleField[]).map(key => <label key={key}>{fields[key]}<input className={field} required={['vin','year','make','model','odometer'].includes(key)}
            inputMode={['year','odometer'].includes(key) ? 'numeric' : 'text'} pattern={key === 'vin' ? '[A-HJ-NPR-Za-hj-npr-z0-9]{17}' : key === 'year' ? '[0-9]{4}' : key === 'odometer' ? '[0-9]{1,7}' : undefined}
            maxLength={key === 'rego' ? 12 : key === 'vin' ? 17 : 100} value={vehicle[key]} onChange={event => {
              setVehicle({ ...vehicle, [key]: key === 'vin' || key === 'rego' ? event.target.value.toUpperCase() : event.target.value });
              if (key === 'vin') { setLookup(null); setPpsr(undefined); }
            }} /></label>)}
        </div>
        <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!vehicle.rego} onClick={() => run(() => lookUp(false))}>Look up registration</button><button type="button" className={button} disabled={!vehicle.vin} onClick={() => run(() => lookUp(true))}>Look up VIN</button><button type="button" className={button} disabled={!vehicle.vin} onClick={() => run(() => checkPpsr(vehicle.vin))}>Check PPSR</button></div>
        <p className="text-sm text-slate-600">Confirm the odometer against the dashboard.</p>
        <p className="text-sm">PPSR {ppsr?.status === 'error' ? 'unavailable' : ppsr?.status || 'not checked'} {ppsr?.reference} · WOVR {lookup?.riskFlags ? (lookup.riskFlags.isWrittenOff ? 'write-off recorded' : 'no write-off returned') : 'not checked'}</p>
        {lookup?.warnings?.map(warning => <p key={warning} className="text-sm text-amber-800">{warning}</p>)}
        <div className="flex gap-3"><button className="underline" type="button" onClick={() => setStep(0)}>Back</button><button className={button}>Continue to photos</button></div>
      </form>}
      {step === 2 && <>
        <nav className="flex flex-wrap gap-2" aria-label="Walk-around photos">{shots.map((item, index) => <button key={item.section} type="button" className={index === angle ? button : 'rounded border px-2 py-1'} onClick={() => setAngle(index)}>{labels[item.section]} {item.photos.length ? '✓' : ''}</button>)}</nav>
        <h3 className="font-semibold">{labels[shot.section]}</h3>
        <label className="block">Take or upload a photo<input type="file" accept="image/*" capture="environment" className={field} disabled={shot.photos.length >= 2} onChange={event => {
          const file = event.target.files?.[0]; event.target.value = ''; if (file) void run(() => capture(file));
        }} /></label>
        <div className="flex flex-wrap gap-3">{shot.photos.map(photo => <div key={photo.id} className="max-w-56 space-y-2 text-sm">
          <img alt={labels[shot.section]} src={`/api/leads/${encodeURIComponent(lead!._id)}/media/${photo.id}/content`} className="h-28 w-44 rounded object-cover" />
          {photo.suggestion && <p>{photo.suggestion}</p>}<button type="button" className="underline" onClick={() => setShot({ photos: shot.photos.filter(item => item.id !== photo.id) })}>Remove</button>
        </div>)}</div>
        <label className="block">Condition notes<textarea className={field} maxLength={2000} value={shot.notes} onChange={event => setShot({ notes: event.target.value })} /></label>
        <div className="flex flex-wrap gap-3"><button className="underline" type="button" onClick={() => angle ? setAngle(angle - 1) : setStep(1)}>Back</button>
          {angle < shots.length - 1 && <button className={button} type="button" onClick={() => setAngle(angle + 1)}>Next angle</button>}
          <button className={button} type="button" disabled={!shots.some(item => item.photos.length)} onClick={() => { setError(''); setStep(3); }}>Review trade-in</button></div>
      </>}
      {step === 3 && <>
        <p><strong>{lead?.customer_name}</strong> · {vehicle.year} {vehicle.make} {vehicle.model} · {vehicle.rego || vehicle.vin} · {vehicle.odometer} km</p>
        <div className="rounded border p-3"><h3 className="font-semibold">AI condition summary</h3>
          {shots.some(item => item.photos.some(photo => photo.suggestion))
            ? shots.flatMap(item => item.photos.filter(photo => photo.suggestion).map(photo => <p key={photo.id} className="text-sm">{labels[item.section]} · {photo.suggestion}</p>))
            : <p className="text-sm">AI analysis unavailable. Record your own assessment.</p>}</div>
        <label className="block">Staff condition notes for valuers<textarea className={field} maxLength={5000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
        <div className="flex gap-3"><button className="underline" type="button" onClick={() => setStep(2)}>Back</button><button className={button} type="button" onClick={() => run(submit)}>Submit for valuation</button></div>
      </>}
    </fieldset>
    {busy && <p role="status" className="text-sm">Working…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
