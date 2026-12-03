'use client';

import { useEffect, useRef, useState } from 'react';
import { leadApi, MergeUnconfirmedError } from '@/lib/api';
import type { Lead } from '@/lib/types';

export function MergeCustomerSummary({ lead, label }: { lead: Lead; label: string }) {
  const assigned = Boolean(lead.owner_id || (lead.owner_name && lead.owner_name.toLowerCase() !== 'unassigned'));
  const vehicle = lead.vehicle && lead.vehicle !== 'Unspecified Vehicle' ? lead.vehicle : 'No vehicle recorded';
  const noteCount = lead.diary_entries?.length || 0;
  return <span className="block min-w-0 space-y-1 break-words rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
    <span className="block font-bold">{label} · {lead.name}</span>
    <span className="block">{lead.phone || 'No mobile'} · <span className={lead.email ? 'text-emerald-800' : 'text-slate-600'}>{lead.email || 'No email'}</span></span>
    <span className="block"><span className={assigned ? 'text-emerald-800' : 'text-slate-600'}>{lead.owner_name || 'Unassigned'}</span> · {lead.status?.replaceAll('_', ' ')}</span>
    <span className="block">{vehicle}{lead.stock_number && ` · Stock ${lead.stock_number}`} · {lead.source}</span>
    <span className="block font-semibold">{noteCount} diary {noteCount === 1 ? 'note' : 'notes'}</span>
  </span>;
}

export function CustomerMerge({ lead, onMerged }: { lead: Lead; onMerged: (lead: Lead) => void }) {
  const [open, setOpen] = useState(false), [related, setRelated] = useState<Lead[]>([]);
  const [primaryId, setPrimaryId] = useState(lead._id), [secondaryId, setSecondaryId] = useState('');
  const [confirmed, setConfirmed] = useState(false), [error, setError] = useState('');
  const [actionInProgress, setActionInProgress] = useState<'merge' | 'check' | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [search, setSearch] = useState('');
  const [retired, setRetired] = useState<Lead[]>([]);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = window.setTimeout(() => {
      leadApi.getRelated(lead._id, search).then(result => { if (current) { setRelated(result.data?.duplicates || []); setRetired(result.data?.merged || []); setConfirmed(false); } })
        .catch(reason => { if (current) setError(reason.message); });
    }, search ? 250 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [open, lead._id, search]);
  const choices = [lead, ...related], primary = choices.find(row => row._id === primaryId), secondary = choices.find(row => row._id === secondaryId);
  const busy = actionInProgress !== null;

  function resetSelection() {
    setConfirmed(false);
    setUnconfirmed(false);
    setError('');
  }

  async function submitMerge(action: 'merge' | 'check') {
    if (submitting.current || (action === 'merge' && (!confirmed || !primary || !secondary))) return;
    submitting.current = true;
    setActionInProgress(action);
    setError('');
    try {
      const run = action === 'merge' ? leadApi.merge : leadApi.checkMerge;
      const updated = await run(primaryId, secondaryId);
      if (active.current) {
        setOpen(false);
        setRelated([]);
        setSecondaryId('');
        resetSelection();
        onMerged(updated);
      }
    } catch (reason) {
      if (!active.current) return;
      const pending = reason instanceof MergeUnconfirmedError;
      setUnconfirmed(pending);
      if (pending) setConfirmed(false);
      setError((reason as Error).message);
    } finally {
      submitting.current = false;
      if (active.current) setActionInProgress(null);
    }
  }

  return <section aria-label="Manager customer merge" className="min-w-0 space-y-3 rounded-xl border border-amber-200 p-3 text-xs">
    <button type="button" disabled={busy} onClick={() => { setOpen(!open); resetSelection(); }} aria-expanded={open} className="min-h-11 text-left font-bold text-blue-700">{open ? 'Close merge review' : 'Manager: review duplicates / merge'}</button>
    {open && <>
      <p>Select the primary customer to keep and the secondary to retire. Missing details, additional mobiles/emails, diary notes, messages, media and linked work transfer to the primary. If the primary is unassigned and the secondary is assigned, the secondary&apos;s assignee and status also carry across.</p>
      <label className="block">Find secondary by customer name or mobile<input aria-label="Find secondary customer" value={search} disabled={busy} onChange={event => { setSearch(event.target.value); setSecondaryId(''); resetSelection(); }} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border p-2" /></label>
      {!related.length && <p>No matching secondary was found at this dealership. Search by name if a mobile is missing.</p>}
      {!!related.length && <>
        <div className="grid gap-3 sm:grid-cols-2"><label className="min-w-0">Primary to keep<select aria-label="Primary customer" value={primaryId} onChange={event => { setPrimaryId(event.target.value); setSecondaryId(''); resetSelection(); }} disabled={busy} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border p-2">{choices.map(row => <option key={row._id} value={row._id}>{row.name} · {row.source} · {row.owner_name}</option>)}</select></label>
          <label className="min-w-0">Secondary to retire<select aria-label="Secondary customer" value={secondaryId} onChange={event => { setSecondaryId(event.target.value); resetSelection(); }} disabled={busy} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border p-2"><option value="">Choose secondary</option>{choices.filter(row => row._id !== primaryId).map(row => <option key={row._id} value={row._id}>{row.name} · {row.source} · {row.owner_name}</option>)}</select></label></div>
        {primary && secondary && <><div className="grid gap-2 sm:grid-cols-2"><MergeCustomerSummary lead={primary} label="Primary survives" /><MergeCustomerSummary lead={secondary} label="Secondary retires" /></div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3"><input className="h-5 w-5 shrink-0 accent-blue-700" type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} /><span>I confirm these are the same customer and the selected primary should survive.</span></label>
          <button type="button" disabled={!confirmed || busy} className="min-h-11 w-full rounded-lg bg-slate-900 px-3 py-2 font-semibold text-white disabled:opacity-50 sm:w-auto" onClick={() => submitMerge('merge')}>{actionInProgress === 'merge' ? 'Merging…' : 'Merge into primary'}</button>
        </>}
      </>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {unconfirmed && <button type="button" disabled={busy} className="min-h-11 rounded-lg border px-3 py-2 font-semibold disabled:opacity-50" onClick={() => submitMerge('check')}>{actionInProgress === 'check' ? 'Checking merge status…' : 'Check merge status'}</button>}
      {!!retired.length && <details><summary className="cursor-pointer font-semibold">Retired merged records ({retired.length})</summary>{retired.map(row => <div key={row._id} className="mt-2 space-y-2"><MergeCustomerSummary lead={row} label="Retired source record" />{row.diary_entries?.map((note, index) => <p className="whitespace-pre-wrap" key={index}>{note.author}: {note.note}</p>)}</div>)}</details>}
    </>}
  </section>;
}
