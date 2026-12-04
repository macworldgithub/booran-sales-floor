'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchApi, leadApi } from '@/lib/api';
import { Appraisal, ppsrOutcome, uploadInspection, wovrOutcome } from '@/lib/appraisals';
import { prepareInspectionPhoto } from '@/lib/inspection-photo';
import type { Lead } from '@/lib/types';
import { RooftopOptions } from '@/components/ui/RooftopOptions';
import { specificDealerships } from '@/lib/locations';
import { TradeInNotes } from '@/components/customer/TradeInNotes';
import { TradeVehicleSpecifications } from '@/components/customer/TradeVehicleSpecifications';

const field = 'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white p-2 text-base text-slate-900';
const button = 'min-h-11 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';
const labels = { front: 'Front three-quarter', left: 'Left side', rear: 'Rear', right: 'Right side', interior: 'Interior', odometer: 'Odometer', damage: 'Damage or condition close-up', tyres: 'Tyres' };
type Angle = keyof typeof labels;
type Photo = { id: string; name: string; condition?: string; suggestion?: string; analysis?: 'pending' | 'unavailable' };
type Shot = { section: Angle; notes: string; photos: Photo[]; condition?: string };
const fields = { rego: 'Registration', vin: 'VIN', year: 'Year', make: 'Make', model: 'Model', variant: 'Variant', colour: 'Colour', transmission: 'Transmission', fuel: 'Fuel', odometer: 'Odometer (km)' };
type VehicleField = keyof typeof fields;
const blankVehicle = { rego: '', vin: '', year: '', make: '', model: '', variant: '', colour: '', transmission: '', fuel: '', odometer: '' };
type Lookup = Omit<Partial<Appraisal>, 'year' | 'odometer'> & { year?: number; odometer?: number; warnings?: string[]; source?: string };

function VehicleChecks({ lookup }: { lookup: Lookup }) {
  return <section aria-label="Lookup outcome" className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" aria-live="polite">
    <h3 className="font-bold">Lookup outcome</h3>
    <dl className="grid grid-cols-2 gap-2">
      <div><dt className="text-slate-600">PPSR</dt><dd className={lookup.ppsr?.status === 'clear' ? 'font-semibold text-emerald-800' : 'font-semibold text-amber-900'}>{ppsrOutcome(lookup.ppsr)}</dd>
        {lookup.ppsr?.reference && <dd className="break-all text-xs text-slate-600">{lookup.ppsr.reference}</dd>}</div>
      <div><dt className="text-slate-600">WOVR</dt><dd className={lookup.wovr_status === 'clear' ? 'font-semibold text-emerald-800' : 'font-semibold text-amber-900'}>{wovrOutcome(lookup.wovr_status, lookup.riskFlags)}</dd></div>
    </dl>
    {lookup.source === 'Entered VIN' && <p>Vehicle details were unavailable. Confirm them below.</p>}
    {lookup.warnings?.map(warning => <p key={warning} className="text-amber-800">{warning}</p>)}
    <TradeVehicleSpecifications values={lookup.vehicle_specifications} />
  </section>;
}

export function NewTradeIn({ rooftop, initialLeadId, onSaved }: { rooftop: string; initialLeadId?: string; onSaved: (id: string) => void }) {
  const [lead, setLead] = useState<Lead | null>(null);
  const [search, setSearch] = useState(''), [matches, setMatches] = useState<Lead[]>([]);
  const [newCustomer, setNewCustomer] = useState(false);
  const [customer, setCustomer] = useState({ customer_name: '', customer_phone: '', customer_email: '', dealership_name: specificDealerships([rooftop])[0] || '' });
  const [vehicle, setVehicle] = useState(blankVehicle), [state, setState] = useState('VIC');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [checkingVehicle, setCheckingVehicle] = useState(false);
  const [shots, setShots] = useState<Shot[]>(() => (Object.keys(labels) as Angle[]).map(section => ({ section, photos: [], notes: '' })));
  const [step, setStep] = useState(0), [angle, setAngle] = useState(0);
  const [notes, setNotes] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const uploadInFlight = useRef(false);
  const requestId = useRef('');
  const identifiedVin = useRef('');
  const shot = shots[angle];
  const photoCount = shots.reduce((count, section) => count + section.photos.length, 0);
  const anglesCaptured = shots.filter(section => section.photos.length > 0).length;
  const analysing = shots.some(item => item.photos.some(photo => photo.analysis === 'pending'));
  const base = `/leads/${encodeURIComponent(lead?._id || '')}/appraisals`;
  useEffect(() => {
    if (!initialLeadId) return;
    const controller = new AbortController();
    setBusy(true);
    leadApi.getLead(initialLeadId, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted && result.data) setLead(result.data);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [initialLeadId]);
  useEffect(() => {
    if (lead || newCustomer || search.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      leadApi.getLeads({ rooftop, search, limit: 12 }, { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setMatches(result.data || []); })
        .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [lead, newCustomer, rooftop, search]);
  async function run(operation: () => Promise<void>) {
    setBusy(true); setError('');
    try { await operation(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  const setShot = (change: Partial<Shot>) => setShots(previous => previous.map((item, index) => index === angle ? { ...item, ...change } : item));
  async function lookUp(byVin: boolean) {
    setLookup(null); setCheckingVehicle(true);
    try {
      const query = new URLSearchParams({ rooftop: lead?.dealership_name || rooftop });
      const result = await fetchApi<Lookup>(`/appraisals/vehicle-lookup?${query}`, {
        method: 'POST', body: JSON.stringify(byVin ? { vin: vehicle.vin } : { rego: vehicle.rego, state }),
        timeoutMs: 48000, notifyDataChanged: false,
      });
      const data = result.data;
      if (!data?.vin) throw new Error('No vehicle was found. Confirm the registration or VIN.');
      const changedVin = Boolean(identifiedVin.current && identifiedVin.current !== data.vin);
      identifiedVin.current = data.vin;
      setVehicle(previous => {
        const next = changedVin ? { ...blankVehicle, rego: byVin ? '' : previous.rego } : { ...previous };
        for (const key of Object.keys(fields) as VehicleField[]) if (data[key] != null && data[key] !== '') next[key] = String(data[key]);
        return next;
      });
      setLookup(data);
    } finally {
      setCheckingVehicle(false);
    }
  }
  async function capture(file: File) {
    const section = shot.section;
    const photo = await uploadInspection(lead!._id, await prepareInspectionPhoto(file, section));
    setShots(previous => previous.map(item => item.section === section
      ? { ...item, photos: [...item.photos, { ...photo, analysis: 'pending' }] } : item));
    const update = (patch: Partial<Photo>) => setShots(previous => previous.map(item => item.section === section
      ? { ...item, photos: item.photos.map(current => current.id === photo.id ? { ...current, ...patch } : current) } : item));
    void fetchApi<{ notes: string; condition: string }>(`${base}/damage-suggestion`, {
      method: 'POST', body: JSON.stringify({ photoId: photo.id }), timeoutMs: 25000, notifyDataChanged: false,
    }).then(result => {
      if (result.data) update({ condition: result.data.condition, suggestion: result.data.notes, analysis: undefined });
      else update({ analysis: 'unavailable' });
    }).catch(() => update({ analysis: 'unavailable' }));
  }
  async function attachPhoto(file: File) {
    if (uploadInFlight.current || !lead || shot.photos.length >= 2) return;
    uploadInFlight.current = true;
    setUploading(true); setError('');
    try { await capture(file); }
    catch (reason) { setError((reason as Error).message); }
    finally { uploadInFlight.current = false; setUploading(false); }
  }
  async function submit() {
    if (anglesCaptured < shots.length || analysing || uploadInFlight.current) return;
    if (!notes.trim() && !shots.some(item => item.photos.some(photo => photo.suggestion) || item.notes.trim())) {
      throw new Error('Review the photos and add condition notes before submitting.');
    }
    requestId.current ||= crypto.randomUUID();
    const result = await fetchApi<Appraisal>(base, { method: 'POST', body: JSON.stringify({
      ...vehicle, year: Number(vehicle.year), odometer: Number(vehicle.odometer),
      notes, submitForValuation: true, requestId: requestId.current,
      walkaround: shots.map(item => ({ section: item.section, notes: item.notes,
        condition: item.condition || 'unchecked',
        photoIds: item.photos.map(photo => photo.id) })),
    }) });
    if (!result.data) throw new Error('Unable to confirm the submission. Retry to recover it.');
    onSaved(result.data._id);
  }
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <h2 className="text-xl font-bold">New Trade-In</h2>
    <ol aria-label="Trade-in steps" className="grid grid-cols-4 gap-1 text-center text-xs sm:text-sm">
      {['Vehicle', 'Customer', 'Photos', 'Review'].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}
        className={`min-w-0 border-b-2 px-0.5 pb-2 ${step === index ? 'border-blue-800 font-bold text-blue-900' : 'border-slate-200 text-slate-600'}`}>{index + 1}. {label}</li>)}
    </ol>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      {step === 0 && <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        void run(async () => { if (!lookup) await lookUp(true); setStep(1); });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-2">
              <label className="min-w-0 text-sm font-semibold">Registration<input className={field} autoCapitalize="characters" maxLength={12} value={vehicle.rego}
                onChange={event => {
                  const rego = event.target.value.toUpperCase();
                  setVehicle(lookup?.rego && vehicle.rego ? { ...blankVehicle, rego } : { ...vehicle, rego });
                  if (lookup?.rego && vehicle.rego) identifiedVin.current = '';
                  setLookup(null); setError('');
                }} /></label>
              <label className="text-sm font-semibold">State<select className={field} value={state} onChange={event => {
                setState(event.target.value);
                if (lookup?.rego && vehicle.rego) {
                  setVehicle({ ...blankVehicle, rego: vehicle.rego });
                  identifiedVin.current = '';
                }
                setLookup(null); setError('');
              }}>{['VIC','NSW','QLD','SA','WA','TAS','NT','ACT'].map(value => <option key={value}>{value}</option>)}</select></label>
            </div>
            <button type="button" className={`${button} w-full bg-blue-800`} disabled={!vehicle.rego.trim()} onClick={() => run(() => lookUp(false))}>Look up registration</button>
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-semibold">VIN<input className={field} required pattern="[A-HJ-NPR-Za-hj-npr-z0-9]{17}" autoCapitalize="characters" maxLength={17} value={vehicle.vin}
              onChange={event => {
                const vin = event.target.value.toUpperCase();
                const wasIdentified = Boolean(identifiedVin.current && vin !== identifiedVin.current);
                setVehicle(wasIdentified ? { ...blankVehicle, vin } : { ...vehicle, vin });
                if (wasIdentified) identifiedVin.current = '';
                setLookup(null); setError('');
              }} /></label>
            <button type="button" className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 disabled:opacity-40"
              disabled={!/^[A-HJ-NPR-Z0-9]{17}$/.test(vehicle.vin)} onClick={() => run(() => lookUp(true))}>Look up VIN</button>
          </div>
        </div>
        {checkingVehicle && <p role="status" className="text-sm text-slate-600">Looking up vehicle details, PPSR and WOVR…</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {lookup && <VehicleChecks lookup={lookup} />}
        <section aria-label="Vehicle details" className="space-y-2">
          <h3 className="font-bold">Vehicle details</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            {(Object.keys(fields) as VehicleField[]).filter(key => key !== 'rego' && key !== 'vin').map(key =>
              <label key={key} className="text-sm">{fields[key]}<input className={field} required={['year','make','model','odometer'].includes(key)}
                inputMode={['year','odometer'].includes(key) ? 'numeric' : 'text'} pattern={key === 'year' ? '[0-9]{4}' : key === 'odometer' ? '[0-9]{1,7}' : undefined}
                maxLength={key === 'year' ? 4 : key === 'odometer' ? 7 : 100} value={vehicle[key]} onChange={event => setVehicle({ ...vehicle, [key]: event.target.value })} /></label>)}
          </div>
          <p className="text-sm text-slate-600">Confirm the odometer against the dashboard.</p>
        </section>
        <button className={button}>Continue to customer</button>
      </form>}
      {step === 1 && <>
        {lead ? <p><strong>{lead.customer_name}</strong> · {lead.dealership_name}</p> : <>
          <div className="flex gap-2"><button type="button" className="rounded border px-3 py-2" aria-pressed={!newCustomer} onClick={() => setNewCustomer(false)}>Existing customer</button><button type="button" className="rounded border px-3 py-2" aria-pressed={newCustomer} onClick={() => setNewCustomer(true)}>New customer</button></div>
          {newCustomer ? <form className="grid gap-3 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); void run(async () => {
            const result = await leadApi.createLead({ ...customer, source: 'Walk-in Showroom' });
            if (!result.data) throw new Error('Unable to create the customer.');
            setLead(result.data); setStep(2);
          }); }}>
            <label>Name<input className={field} value={customer.customer_name} onChange={event => setCustomer({ ...customer, customer_name: event.target.value })} required /></label>
            <label>Mobile<input className={field} type="tel" value={customer.customer_phone} onChange={event => setCustomer({ ...customer, customer_phone: event.target.value })} required /></label>
            <label>Email<input className={field} type="email" value={customer.customer_email} onChange={event => setCustomer({ ...customer, customer_email: event.target.value })} /></label>
            <label>Dealership<select className={field} required value={customer.dealership_name} onChange={event => setCustomer({ ...customer, dealership_name: event.target.value })}><option value="">Select dealership</option><RooftopOptions allowAll={false} /></select></label>
            <button className={button}>Create customer and continue</button>
          </form> : <>
            <label className="block">Find a customer<input className={field} value={search} onChange={event => { setSearch(event.target.value); setMatches([]); }} placeholder="Name, phone or email" /></label>
            <div className="grid gap-2 sm:grid-cols-2">{matches.map(row => <button className="rounded-lg border p-3 text-left" type="button" key={row._id} onClick={() => { setLead(row); setStep(2); }}>{row.customer_name} · {row.dealership_name}</button>)}</div>
          </>}
        </>}
        <div className="flex flex-wrap gap-3">
          <button className="underline" type="button" onClick={() => { setError(''); setStep(0); }}>Back to vehicle</button>
          {lead && <><button className={button} type="button" onClick={() => setStep(2)}>Continue to photos</button>
            <button type="button" className="underline" onClick={() => { setLead(null); setMatches([]); setSearch(''); setShots(shots.map(item => ({ section: item.section, photos: [], notes: '' }))); setNotes(''); requestId.current = ''; }}>Change customer</button></>}
        </div>
      </>}
      {step === 2 && <>
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
          <p className="text-xs font-semibold text-blue-800">Photo {angle + 1} of {shots.length}</p>
          <h3 className="text-lg font-bold">{labels[shot.section]}</h3>
          <p role="status" className="mt-1 text-sm text-slate-700">{anglesCaptured} of {shots.length} required views photographed · {photoCount} attached</p>
          <progress className="mt-2 block h-2 w-full accent-blue-800" aria-label="Angles photographed" max={shots.length} value={anglesCaptured} />
        </div>
        <nav className="flex flex-wrap gap-2" aria-label="Walk-around photos">{shots.map((item, index) => <button key={item.section} type="button" aria-current={index === angle ? 'step' : undefined} className={index === angle ? button : 'min-h-11 rounded border px-2 py-1'} onClick={() => setAngle(index)}>{labels[item.section]} {item.photos.length ? '✓' : ''}</button>)}</nav>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['Choose from gallery', 'Take a photo'] as const).map((label, index) => <label key={label} className="block min-w-0">{label}
            <input type="file" accept="image/*,.jpg,.jpeg,.jfif,.png,.webp" capture={index === 1 ? 'environment' : undefined} className={field}
              disabled={uploading || shot.photos.length >= 2} onChange={event => {
                const file = event.target.files?.[0]; event.target.value = ''; if (file) void attachPhoto(file);
              }} />
          </label>)}
        </div>
        {uploading && <p role="status" className="text-sm text-blue-800">Uploading photo… You can continue through the angles.</p>}
        <div className="flex flex-wrap gap-3">{shot.photos.map(photo => <div key={photo.id} className="max-w-56 space-y-2 text-sm">
          <img alt={labels[shot.section]} src={`/api/leads/${encodeURIComponent(lead!._id)}/media/${photo.id}/content`} className="h-28 w-44 rounded object-cover" />
          {photo.suggestion && <><p>AI suggestion · {photo.suggestion}</p>
            <button type="button" className="mr-2 underline" onClick={() => setShot({ condition: photo.condition, notes: [shot.notes, photo.suggestion].filter(Boolean).join('\n').slice(0, 2000) })}>Use suggestion</button></>}
          {photo.analysis && <p>{photo.analysis === 'pending' ? 'Analysing photo…' : 'AI unavailable for this photo'}</p>}
          <button type="button" className="underline" onClick={() => setShot({ photos: shot.photos.filter(item => item.id !== photo.id) })}>Remove</button>
        </div>)}</div>
        <label className="block">Your assessment<select className={field} value={shot.condition || 'unchecked'} onChange={event => setShot({ condition: event.target.value })}>
          <option value="unchecked">Not assessed</option><option value="clear">No visible damage</option><option value="damage">Damage or wear observed</option>
        </select></label>
        <label className="block">Condition notes<textarea className={field} maxLength={2000} value={shot.notes} onChange={event => setShot({ notes: event.target.value })} /></label>
        <div className="flex flex-wrap gap-3"><button className="min-h-11 underline" type="button" disabled={uploading && angle === 0} onClick={() => angle ? setAngle(angle - 1) : setStep(1)}>Back</button>
          {angle < shots.length - 1 && <button className={`${button} bg-blue-800`} type="button" onClick={() => setAngle(angle + 1)}>Next view</button>}
          <button className={angle === shots.length - 1 ? `${button} bg-blue-800` : 'min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold text-blue-900'} type="button" onClick={() => setStep(3)}>Review trade-in</button>
        </div>
      </>}
      {step === 3 && <>
        <section className="space-y-1 rounded-lg border p-3 text-sm">
          <h3 className="font-bold">Review vehicle and customer</h3>
          <p><strong>{vehicle.year} {vehicle.make} {vehicle.model} {vehicle.variant}</strong> · {vehicle.rego || vehicle.vin} · {vehicle.odometer} km</p>
          <p>VIN {vehicle.vin} · {[vehicle.colour, vehicle.transmission, vehicle.fuel].filter(Boolean).join(' · ')}</p>
          <p><strong>Attached to</strong> {lead?.customer_name} · {lead?.dealership_name}</p>
        </section>
        {lookup && <VehicleChecks lookup={lookup} />}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="Photos to submit">
          {shots.flatMap(item => item.photos.map(photo => <figure key={photo.id} className="min-w-0 text-xs text-slate-600">
            <img className="h-20 w-full rounded object-cover" alt={labels[item.section]} src={`/api/leads/${encodeURIComponent(lead!._id)}/media/${photo.id}/content`} />
            <figcaption className="mt-1">{labels[item.section]}</figcaption>
          </figure>))}
        </div>
        <div className="rounded border p-3"><h3 className="font-semibold">AI condition summary</h3>
          {shots.some(item => item.photos.some(photo => photo.suggestion))
            ? shots.flatMap(item => item.photos.filter(photo => photo.suggestion).map(photo => <p key={photo.id} className="text-sm">{labels[item.section]} · {photo.suggestion}</p>))
            : <p className="text-sm">{shots.some(item => item.photos.some(photo => photo.analysis === 'pending'))
              ? 'Photo analysis is in progress. You can add your assessment now.'
              : 'AI analysis unavailable. Record your own assessment.'}</p>}</div>
        {lead && <TradeInNotes leadId={lead._id} notes={notes} setNotes={setNotes} field={field} />}
        {uploading && <p role="status" className="text-sm text-blue-800">Uploading photo… It will appear here when ready.</p>}
        {!uploading && anglesCaptured < shots.length && <p className="text-sm text-amber-900">Still required: {shots.filter(item => !item.photos.length).map(item => labels[item.section]).join(', ')}.</p>}
        {analysing && <p role="status" className="text-sm">Waiting for photo analysis…</p>}
        <div className="flex flex-wrap gap-3"><button className="min-h-11 underline" type="button" onClick={() => setStep(2)}>Back to photos</button><button className={`${button} bg-blue-800`} type="button" disabled={uploading || analysing || anglesCaptured < shots.length} onClick={() => run(submit)}>Submit for valuation</button></div>
      </>}
    </fieldset>
    {busy && !checkingVehicle && <p role="status" className="text-sm">Working…</p>}
    {step !== 0 && error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
