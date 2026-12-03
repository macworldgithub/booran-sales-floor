'use client';

import React, { useEffect, useState } from 'react';
import { Copy, Pencil, Plus } from 'lucide-react';
import { leadApi } from '@/lib/api';
import { displayCustomerPhone } from '@/lib/phone-display';
import { Lead } from '@/lib/types';

export function CustomerPhoneEditor({ lead, disabled = false, onUpdated, onEditingChange }: {
  lead: Lead;
  disabled?: boolean;
  onUpdated: (lead: Lead) => void;
  onEditingChange: (editing: boolean) => void;
}) {
  const number = displayCustomerPhone(lead.phone || lead.customer_phone);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(number);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copyResult, setCopyResult] = useState<{ number: string; copied: boolean }>();
  useEffect(() => { if (!editing) setDraft(number); }, [number, editing]);

  const copyNumber = async () => {
    setCopyResult(undefined);
    try {
      await navigator.clipboard.writeText(number);
      setCopyResult({ number, copied: true });
    } catch {
      setCopyResult({ number, copied: false });
    }
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || disabled) return;
    setSaving(true); setError('');
    try {
      const result = await leadApi.updateLead(lead._id, { customer_phone: draft.trim() });
      if (!result.data) throw new Error('The mobile number could not be saved.');
      onUpdated(result.data);
      setEditing(false); onEditingChange(false);
    } catch (err) { setError(err instanceof Error ? err.message : 'The mobile number could not be saved.'); }
    finally { setSaving(false); }
  };

  if (editing) return <form onSubmit={save} className="min-w-0 space-y-2">
    <label className="block text-[10px] font-bold uppercase text-slate-500">Mobile number
      <input aria-label="Lead mobile number" type="tel" inputMode="tel" autoComplete="tel" maxLength={50} value={draft} disabled={saving || disabled} onChange={(event) => setDraft(event.target.value)} placeholder="0412 345 678" className="mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-normal text-slate-900 focus:border-red-500 focus:outline-none" />
    </label>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={saving || disabled} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save number'}</button>
      <button type="button" disabled={saving} onClick={() => { setDraft(number); setError(''); setEditing(false); onEditingChange(false); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
    </div>
  </form>;

  return <div className="min-w-0">
    <p className="text-[10px] uppercase font-bold text-slate-400 font-mono">Mobile</p>
    <div className="flex flex-wrap items-center gap-x-2">
      <p className="break-all text-xs font-semibold text-slate-800">{number || 'Not provided'}</p>
      {number && <button type="button" onClick={copyNumber} aria-label="Copy mobile number" title="Copy mobile number" className="inline-flex min-h-8 items-center gap-1 rounded px-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 hover:underline">
        <Copy aria-hidden="true" className="h-3 w-3" /> Copy
      </button>}
    </div>
    <p role="status" className="text-[11px] text-slate-600">{copyResult?.number === number && (copyResult.copied ? 'Copied to clipboard' : 'Could not copy. Select the number to copy it.')}</p>
    {!!lead.alternate_phones?.length && (
      <p className="break-words text-[11px] text-slate-500 mt-0.5">
        Additional: {lead.alternate_phones.map(displayCustomerPhone).join(', ')}
      </p>
    )}
    <button type="button" disabled={disabled} onClick={() => { setError(''); setCopyResult(undefined); setEditing(true); onEditingChange(true); }} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline disabled:opacity-50">
      {number ? <Pencil className="h-3 w-3" /> : <Plus className="h-3 w-3" />}{number ? 'Edit number' : 'Add number'}
    </button>
  </div>;
}
