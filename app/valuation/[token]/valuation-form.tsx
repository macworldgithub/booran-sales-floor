'use client';

import { useEffect, useState } from 'react';
import { quoteCents } from '@/lib/vehicle-quotes';
import { ppsrOutcome, wovrOutcome, type Appraisal, type TradePhotoAssessment } from '@/lib/appraisals';
import { TradeVehicleSpecifications } from '@/components/customer/TradeVehicleSpecifications';

type Valuation = Pick<Appraisal, 'dealership' | 'rego' | 'vin' | 'year' | 'make' | 'model' | 'variant' | 'colour'
  | 'transmission' | 'fuel' | 'odometer' | 'registration' | 'riskFlags' | 'wovr_status' | 'ppsr' | 'ai_summary' | 'notes' | 'vehicle_specifications'> & {
    submitted: boolean;
    inspection?: { section: string; condition: string; notes: string; photos: {
      id: string; assessment?: Pick<TradePhotoAssessment, 'condition' | 'notes'> & { origin: 'ai' | 'staff' };
    }[] }[];
  };
const labels: Record<string, string> = { front: 'Front three-quarter', left: 'Left side', right: 'Right side', rear: 'Rear', interior: 'Interior', odometer: 'Odometer', damage: 'Damage close-up', tyres: 'Tyres' };

export function ValuationForm({ token }: { token: string }) {
  const [valuation, setValuation] = useState<Valuation>();
  const [loading, setLoading] = useState(true), [submitting, setSubmitting] = useState(false);
  const [amount, setAmount] = useState(''), [notes, setNotes] = useState(''), [error, setError] = useState('');
  const path = `/api/public/valuations/${encodeURIComponent(token)}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(path, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok || !result.data) throw new Error(result.error || 'The valuation is unavailable.');
      setValuation(result.data);
    }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [path]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valuation || submitting) return;
    setSubmitting(true); setError('');
    try {
      if (!amount.trim()) throw new Error('Enter an offer in Australian dollars.');
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountCents: quoteCents(amount), notes }) });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'The valuation could not be submitted.');
      setValuation({ ...valuation, submitted: true });
    } catch (reason) { setError((reason as Error).message); }
    finally { setSubmitting(false); }
  }
  return <main className="mx-auto max-w-3xl space-y-4 px-4 py-8 text-slate-900">
    <header><h1 className="text-2xl font-bold">Trade-in valuation</h1>{valuation && <p className="text-slate-600">{valuation.dealership}</p>}</header>
    {loading && <p role="status">Loading appraisal…</p>}
    {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {valuation && <>
      <section className="space-y-2 rounded-xl border bg-white p-4">
        <h2 className="text-lg font-bold">{valuation.year} {valuation.make} {valuation.model}</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">{[
          ['Registration', valuation.rego], ['VIN', valuation.vin], ['Variant', valuation.variant], ['Colour', valuation.colour],
          ['Transmission', valuation.transmission], ['Fuel', valuation.fuel], ['Odometer', valuation.odometer == null ? '' : `${valuation.odometer.toLocaleString('en-AU')} km`],
          ['Registration status', valuation.registration?.status], ['PPSR', ppsrOutcome(valuation.ppsr)],
          ['WOVR', wovrOutcome(valuation.wovr_status, valuation.riskFlags)],
          ['Stolen check', valuation.riskFlags ? (valuation.riskFlags.isStolen ? 'Stolen flag returned' : 'No stolen flag returned') : ''],
        ].map(([key, value]) => <div key={key}><dt className="font-semibold">{key}</dt><dd>{value || 'Unavailable'}</dd></div>)}</dl>
        <TradeVehicleSpecifications values={valuation.vehicle_specifications} />
        <h3 className="mt-3 font-semibold">AI condition summary</h3><p className="whitespace-pre-line text-sm">{valuation.ai_summary || 'No AI summary available.'}</p>
        <h3 className="mt-3 font-semibold">Staff notes</h3><p className="whitespace-pre-line text-sm">{valuation.notes || 'No staff notes.'}</p>
      </section>
      <section className="space-y-3 rounded-xl border bg-white p-4">
        <h2 className="text-lg font-bold">Walk-around photos</h2>
        {valuation.inspection?.filter(section => section.photos.length || section.notes).map(section => <div className="space-y-2 border-t pt-3" key={section.section}>
          <h3 className="font-semibold">{labels[section.section] || section.section}</h3>{section.notes && <p className="text-sm">{section.notes}</p>}
          <div className="grid grid-cols-2 gap-2">{section.photos.map(({ id, assessment }) => <div key={id}><a href={`${path}/photos/${id}`} target="_blank" rel="noreferrer">
            <img src={`${path}/photos/${id}`} className="h-36 w-full rounded object-cover" loading="lazy" alt={labels[section.section] || section.section} />
          </a>{assessment && <p className="mt-1 text-sm"><strong>{assessment.origin === 'staff' ? 'Staff assessment' : 'AI suggestion'}</strong>
            {assessment.notes && <> · {assessment.notes}</>}</p>}</div>)}</div>
        </div>)}
      </section>
      {valuation.submitted ? <p role="status" className="rounded-xl border bg-emerald-50 p-4 font-semibold text-emerald-800">Your valuation has been submitted.</p>
        : <form className="space-y-3 rounded-xl border bg-white p-4" onSubmit={submit}>
          <h2 className="text-lg font-bold">Submit valuation</h2>
          <label className="block">Offer (AUD)<input className="mt-1 w-full rounded border p-2" required disabled={submitting} type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></label>
          <label className="block">Notes (optional)<textarea className="mt-1 w-full rounded border p-2" disabled={submitting} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
          <button className="rounded bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={submitting}>{submitting ? 'Submitting…' : 'Submit valuation'}</button>
        </form>}
    </>}
  </main>;
}
