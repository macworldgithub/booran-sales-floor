'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchApi } from '@/lib/api';
import type { Lead } from '@/lib/types';
import { MergeCustomerSummary } from './CustomerMerge';
import { ActivityNoteCard } from './ActivityNoteCard';

type Review = { id: string; dealership: string; requestedName: string; updatedAt: string; incoming: Lead; candidates: Lead[];
  incomingPrimaryId?: string | null; incomingSurvivorId?: string | null; incomingIsSaved?: boolean; alreadyLinked?: boolean; reviewVersion?: string };
const button = 'min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-xs font-semibold disabled:opacity-50 sm:w-auto';

function reviewKey(review: Review) {
  const details = (lead: Lead) => [lead._id, lead.name, lead.phone, lead.email, lead.owner_name,
    lead.status, lead.source, lead.vehicle, lead.stock_number, lead.diary_entries];
  // Polling can change updatedAt without changing the details the manager confirmed.
  // Keep that form mounted; require fresh confirmation when the reviewed details change.
  return JSON.stringify([review.id, review.dealership, review.requestedName, review.incomingPrimaryId, review.incomingSurvivorId, review.reviewVersion,
    details(review.incoming), review.candidates.map(details)]);
}

export function ManagerMergeRequests({ rooftop, revision, onOpenLead }: { rooftop: string; revision: number; onOpenLead: (lead: Lead) => void }) {
  const [stored, setStored] = useState<{ site: string; rows: Review[]; total: number; totalPages: number } | null>(null);
  const [page, setPage] = useState(1), [version, setVersion] = useState(0), [error, setError] = useState('');
  const [completed, setCompleted] = useState<{ site: string; name: string } | null>(null);
  const resolved = useRef(new Map<string, string>());
  useEffect(() => {
    const controller = new AbortController();
    fetchApi<Review[]>(`/merge-requests?rooftop=${encodeURIComponent(rooftop)}&page=${page}&limit=10`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) {
        const rows = (result.data || []).filter(review => resolved.current.get(review.id) !== review.updatedAt);
        const completed = (result.data?.length || 0) - rows.length;
        setStored({ site: rooftop, rows, total: Math.max(0, (result.pagination?.total || 0) - completed), totalPages: Math.max(1, result.pagination?.totalPages || 1) });
        setError('');
      } })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [rooftop, revision, page, version]);
  const data = stored?.site === rooftop ? stored : null;
  return <details className="min-w-0 space-y-3 rounded-xl border border-amber-200 p-3">
    <summary className="cursor-pointer text-sm font-bold">Suggested merges and merge requests ({data?.total || 0})</summary>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    {completed?.site === rooftop && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">Merge complete. {completed.name} is the surviving primary.</p>}
    {data?.total === 0 && <p className="text-xs">No open merge suggestions or requests.</p>}
    {data?.rows.map(review => <MergeReview key={reviewKey(review)} review={review} onOpenLead={onOpenLead} onRefresh={() => setVersion(value => value + 1)} onResolved={primary => {
      if (primary) setCompleted({ site: rooftop, name: primary.name });
      resolved.current.set(review.id, review.updatedAt);
      setStored(current => current?.site === rooftop ? { ...current, rows: current.rows.filter(row => row.id !== review.id),
        total: Math.max(0, current.total - 1) } : current);
      setVersion(value => value + 1);
    }} />)}
    {data && data.totalPages > 1 && <div className="flex items-center gap-2"><button className={button} disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Previous requests</button><span className="text-xs">{page}/{data.totalPages}</span><button className={button} disabled={page >= data.totalPages} onClick={() => setPage(value => value + 1)}>Next requests</button></div>}
  </details>;
}

export function MergeReview({ review, onOpenLead, onResolved, onRefresh }: { review: Review; onOpenLead: (lead: Lead) => void; onResolved: (primary: Lead) => void; onRefresh: () => void }) {
  const suggestedId = review.incomingPrimaryId || review.candidates[0]?._id || '';
  const [candidateId, setCandidateId] = useState(suggestedId);
  const [keepIncoming, setKeepIncoming] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const candidate = review.candidates.find(row => row._id === candidateId);
  const primary = keepIncoming ? review.incoming : candidate;
  const primaryId = keepIncoming ? review.incomingSurvivorId : candidateId;
  const canResolve = Boolean(primary && primaryId && candidate && (!review.alreadyLinked || review.incomingPrimaryId));
  const previewOnly = keepIncoming && !review.incomingIsSaved;
  const endpoint = `/merge-requests/${encodeURIComponent(review.id)}`;

  function changeSelection(incoming: boolean) {
    setKeepIncoming(incoming);
    setPreviewOpen(false);
    setConfirmed(false);
    setUnconfirmed(false);
    setError('');
  }

  async function checkStatus(id: string) {
    const result = await fetchApi<Lead | null>(`${endpoint}/status?primaryId=${encodeURIComponent(id)}`, { timeoutMs: 5000 });
    return result.data;
  }

  async function submit(checkOnly = false) {
    if (!canResolve || !primary || !primaryId || (!checkOnly && !confirmed) || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      let result: Lead | null | undefined;
      if (checkOnly) result = await checkStatus(primaryId);
      else {
        try {
          const response = await fetchApi<Lead>(`${endpoint}/resolve`, { method: 'POST', timeoutMs: 90000,
            body: JSON.stringify({ primaryId, candidateId, keepIncoming, confirmed, expectedUpdatedAt: review.updatedAt, reviewVersion: review.reviewVersion }) });
          result = response.data ?? primary;
        } catch (reason) {
          const { name, status } = reason as Error & { status?: number };
          if (name === 'AbortError' || (status && status < 500 && status !== 408)) throw reason;
          result = await checkStatus(primaryId).catch(checkError => {
            if ([401, 403, 404, 409].includes(checkError.status) || checkError.name === 'AbortError') throw checkError;
            return null;
          });
        }
      }
      if (!active.current) return;
      if (result) onResolved(result);
      else { setUnconfirmed(true); setConfirmed(false); setError('The merge is still unconfirmed. Check its status before submitting again.'); }
    } catch (reason) {
      if (active.current) { setError((reason as Error).message); setConfirmed(false); }
    } finally {
      submitting.current = false;
      if (active.current) setBusy(false);
    }
  }

  const card = (record: Lead, incoming: boolean, label: string) => <label className={`min-w-0 rounded-xl border p-2 ${keepIncoming === incoming ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white'}`}>
    <span className="mb-2 flex items-center gap-2 px-1 text-xs font-semibold">
      <input type="radio" name={`merge-primary-${review.id}`} checked={keepIncoming === incoming}
        onChange={() => changeSelection(incoming)} disabled={busy || incoming && !review.incomingSurvivorId}
        value={incoming ? 'incoming' : 'existing'} className="h-5 w-5 shrink-0 accent-blue-700" />
      <span>{incoming ? 'Keep the incoming record' : 'Keep the existing record'}</span>
    </span>
    <MergeCustomerSummary lead={record} label={label} />
  </label>;
  return <div className="min-w-0 space-y-3 break-words rounded-lg border p-3 text-xs">
    <p className="font-semibold">{review.incoming.name} · {review.incoming.phone} · {review.dealership}</p>
    {review.requestedName === 'Nextgate' && review.incomingIsSaved
      ? <p>Nextgate suggested a merge. The incoming enquiry has its own lead and can be assigned while you review the match.</p>
      : <p>Flagged by {review.requestedName} for duplicate review.</p>}
    {review.incomingPrimaryId && <p role="status" className="rounded-lg bg-blue-50 p-3 text-blue-900">This enquiry is already linked to its current primary customer. Confirm the details to transfer any missing information and clear this stale review.</p>}
    {review.candidates.length > 1 && <label className="block min-w-0">Existing record to compare<select value={candidateId} disabled={busy || Boolean(review.incomingPrimaryId)} onChange={event => { setCandidateId(event.target.value); changeSelection(false); }} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2">{review.candidates.map(row => <option key={row._id} value={row._id}>{row.name} · {row.source} · {row.owner_name}{row._id === suggestedId ? ' · Suggested' : ''}</option>)}</select></label>}
    {candidate && <fieldset className="min-w-0 space-y-2" disabled={!canResolve || busy}>
      <legend className="pb-1 font-bold">Which record should survive as the primary?</legend>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        {card(candidate, false, candidateId === suggestedId ? 'Suggested primary' : 'Existing prospect')}
        {card(review.incoming, true, 'Incoming enquiry')}
      </div>
    </fieldset>}
    {canResolve && primary && <>
      <label className="flex min-h-11 cursor-pointer select-none items-start gap-3 rounded-lg border border-slate-200 p-3 has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50">
        <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer accent-blue-700" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy} />
        <span><strong>I confirm these records belong to the same customer and {primary.name} should survive as the primary.</strong><span className="mt-1 block">Missing details and diary notes from the other record will be transferred.</span></span>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={button} aria-expanded={previewOnly ? previewOpen : undefined} onClick={() => {
          if (previewOnly) setPreviewOpen(value => !value); else onOpenLead(primary);
        }}>{previewOnly && previewOpen ? 'Close selected primary' : 'Open selected primary'}</button>
        <button type="button" className="min-h-11 w-full rounded-lg bg-blue-800 px-3 py-2 font-semibold text-white disabled:opacity-50 sm:w-auto" disabled={!confirmed || busy}
          onClick={() => submit()}>{busy ? 'Working…' : review.incomingPrimaryId ? 'Transfer missing details and clear review' : 'Merge & transfer missing details'}</button>
        {unconfirmed && <button type="button" className={button} disabled={busy} onClick={() => submit(true)}>Check merge status</button>}
      </div>
      {previewOnly && previewOpen && <section aria-label="Selected primary preview" className="space-y-2 rounded-lg border border-blue-200 p-3">
        <h4 className="font-bold">Incoming primary preview</h4>
        <p>This enquiry will be saved as the primary when the merge completes.</p>
        <MergeCustomerSummary lead={primary} label="Selected primary" />
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {primary.diary_entries?.map((entry, index) => <ActivityNoteCard key={`${entry.id || entry.date}-${index}`} entry={entry} />)}
          {!primary.diary_entries?.length && <p className="text-slate-600">No diary notes</p>}
        </div>
      </section>}
    </>}
    {error && <div className="space-y-2"><p role="alert" className="text-red-700">{error}</p><button type="button" disabled={busy} className={button} onClick={onRefresh}>Refresh this review</button></div>}
    {!canResolve && <p className="text-amber-800">The matching primary is unavailable in this review. <button type="button" className="min-h-11 font-semibold underline" onClick={onRefresh}>Refresh this review</button></p>}
  </div>;
}
