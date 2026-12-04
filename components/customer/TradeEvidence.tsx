'use client';

import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { uploadInspection, type Appraisal, type TradePhotoAssessment } from '@/lib/appraisals';
import { prepareInspectionPhoto } from '@/lib/inspection-photo';

export const tradeViewLabels = {
  front: 'Front three-quarter', right: 'Right side', rear: 'Rear', left: 'Left side', interior: 'Interior / cabin',
  odometer: 'Odometer or identification plate', damage: 'Damage or condition close-up', tyres: 'Tyres or exterior detail',
};
const field = 'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm';
const button = 'min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-40';
const conditions = { unchecked: 'Inconclusive', clear: 'No visible damage', damage: 'Damage or wear observed' };
const vehicles: Record<string, string> = {
  complete: 'InfoAgent report saved', pending: 'Vehicle lookup pending', retrying: 'InfoAgent temporarily unavailable. The lookup will retry.',
  not_found: 'InfoAgent could not match this vehicle. Confirm its VIN or registration and retry.', needs_identifier: 'Enter a VIN or registration for the InfoAgent lookup.',
  not_applicable: 'This asset has no road-vehicle identifier for NEVDIS.',
};
const photoChecks: Record<string, string> = {
  pending: 'Photo analysis pending', retrying: 'Some photos will be checked again', waiting_for_ai: 'AI provider setup pending. You can record your own assessment.',
  complete: 'Photo analysis complete. Review the findings below.', needs_photos: 'Add the required photos to start analysis.',
};

export function tradeEvidenceBlock(row: Appraisal) {
  if (!row.trade_review) return '';
  const count = new Set([...(row.inspection || []).flatMap(section => section.photos.map(photo => photo.photo_hash || photo.id)),
    ...(row.partner_submission?.photos || []).map(photo => `partner:${photo.id}`)]).size;
  if (count < 8) return 'Attach at least eight photos before proceeding to valuation.';
  return ['complete', 'not_applicable'].includes(row.trade_review.vehicle) ? '' : 'Complete the InfoAgent vehicle lookup before proceeding to valuation.';
}

export function TradeEvidence({ row, onUpdate, editable }: { row: Appraisal; onUpdate: (value: Appraisal) => void; editable: boolean }) {
  const photos = [
    ...(row.inspection || []).flatMap(view => view.photos.map(photo => ({ ...photo, section: view.section,
      url: `/api/leads/${encodeURIComponent(row.lead_id)}/media/${encodeURIComponent(photo.id)}/content` }))),
    ...(row.partner_submission?.photos || []).map(photo => ({ id: `partner:${photo.id}`, name: photo.filename, section: photo.section || 'Seller photo',
      url: `/api/appraisals/${encodeURIComponent(row._id)}/partner-photos/${encodeURIComponent(photo.id)}` })),
  ];
  const [selected, setSelected] = useState('');
  const [section, setSection] = useState<keyof typeof tradeViewLabels>('front');
  const [assessment, setAssessment] = useState<TradePhotoAssessment>({ id: '', condition: 'unchecked', notes: '' });
  const [identity, setIdentity] = useState({ vin: row.vin || '', rego: row.rego || '', registration_state: row.registration_state || 'VIC' });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const base = `/appraisals/${encodeURIComponent(row._id)}`;
  const pending = Boolean(row.trade_review && [row.trade_review.vehicle, row.trade_review.photos].some(status => ['pending', 'retrying', 'waiting_for_ai'].includes(status)));
  useEffect(() => {
    if (!pending || busy) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchApi<Appraisal>(base, { signal: controller.signal }).then(result => {
        if (!controller.signal.aborted && result.data) onUpdate(result.data);
      }).catch(() => {});
    }, 12000);
    return () => { window.clearInterval(timer); controller.abort(); };
  }, [base, pending, busy, onUpdate]);
  const select = (id: string) => {
    setSelected(id);
    const initial = row.trade_photo_reviews?.find(item => item.id === id) || row.trade_photo_findings?.find(item => item.id === id);
    setAssessment({ id, condition: initial?.condition || 'unchecked', notes: initial?.notes || '' });
  };
  async function update(path: string, method: string, body: unknown, done: string) {
    const result = await fetchApi<Appraisal>(base + path, { method, body: JSON.stringify(body) });
    if (!result.data) throw new Error('Refresh the appraisal and try again.');
    onUpdate(result.data); setNotice(done);
  }
  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await operation(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  const canEditIdentity = editable && !row.submitted_for_valuation_at && !row.valuation;
  const current = photos.find(photo => photo.id === selected);
  const human = row.trade_photo_reviews?.find(item => item.id === selected);
  const ai = row.trade_photo_findings?.find(item => item.id === selected);
  return <section aria-label="Trade-in vehicle and photo checks" className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-4">
    <h3 className="font-bold">Vehicle and photo checks</h3>
    {row.trade_review && <div className="space-y-1 text-sm"><p>{vehicles[row.trade_review.vehicle]}</p><p>{photoChecks[row.trade_review.photos]}</p></div>}
    {tradeEvidenceBlock(row) && <p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-900">{tradeEvidenceBlock(row)}</p>}
    {editable && row.trade_review?.vehicle !== 'complete' && <form className="grid gap-2 sm:grid-cols-3" onSubmit={event => {
      event.preventDefault(); void run(() => update('/evidence', 'PATCH', { revision: row.revision ?? 0, ...(canEditIdentity ? identity : {}) }, 'Vehicle and photo checks queued.'));
    }}>
      {canEditIdentity && <>
        <label className="text-sm">VIN or hull ID<input className={field} maxLength={30} value={identity.vin} onChange={e => setIdentity({ ...identity, vin: e.target.value.toUpperCase() })} /></label>
        <label className="text-sm">Registration<input className={field} maxLength={12} value={identity.rego} onChange={e => setIdentity({ ...identity, rego: e.target.value.toUpperCase() })} /></label>
        <label className="text-sm">Registration state<select className={field} value={identity.registration_state} onChange={e => setIdentity({ ...identity, registration_state: e.target.value })}>
          {['VIC', 'NSW', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT'].map(state => <option key={state}>{state}</option>)}
        </select></label>
      </>}
      <button className={button} disabled={busy}>Run vehicle and photo checks</button>
    </form>}
    <p className="text-sm font-semibold">{photos.length} photos attached · Minimum 8 for valuation</p>
    {editable && photos.length < 8 && <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm">Photo view<select className={field} value={section} onChange={e => setSection(e.target.value as keyof typeof tradeViewLabels)}>
        {Object.entries(tradeViewLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <label className="text-sm">Attach inspection photo<input type="file" className={field} accept="image/*" capture="environment" disabled={busy}
        onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void run(async () => {
          const photo = await uploadInspection(row.lead_id, await prepareInspectionPhoto(file, section));
          await update('/inspection-photos', 'POST', { revision: row.revision ?? 0, section, photoId: photo.id }, 'Photo attached.');
        }); }} /></label>
    </div>}
    {!!photos.length && <details className="space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-semibold">Review individual photos and AI findings</summary>
      <label className="block text-sm">Inspection photo<select className={field} value={selected} onChange={e => select(e.target.value)}>
        <option value="">Choose a photo</option>{photos.map(photo => <option key={photo.id} value={photo.id}>{tradeViewLabels[photo.section as keyof typeof tradeViewLabels] || photo.section} · {photo.name}</option>)}
      </select></label>
      {current && <>
        <img alt={current.name} src={current.url} className="max-h-64 w-full rounded bg-slate-50 object-contain" />
        {ai && <p className="text-sm"><strong>AI suggestion</strong> · {conditions[ai.condition]} · {ai.notes}</p>}
        {human && <p className="text-sm"><strong>Appraiser assessment</strong> · {conditions[human.condition]} · {human.notes}</p>}
        {editable && <form className="space-y-2" onSubmit={event => {
          event.preventDefault(); void run(() => update('/photo-assessment', 'POST', { revision: row.revision ?? 0, photoId: current.id, condition: assessment.condition, notes: assessment.notes }, 'Photo assessment saved.'));
        }}>
          <label className="block text-sm">Your assessment<select className={field} value={assessment.condition} onChange={e => setAssessment({ ...assessment, condition: e.target.value as TradePhotoAssessment['condition'] })}>{Object.entries(conditions).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
          <label className="block text-sm">Assessment notes<textarea className={field} maxLength={2000} value={assessment.notes} onChange={e => setAssessment({ ...assessment, notes: e.target.value })} /></label>
          <button className={button} disabled={busy}>Save assessment</button>
        </form>}
      </>}
    </details>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
  </section>;
}
