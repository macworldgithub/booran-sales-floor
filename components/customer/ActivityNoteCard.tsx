import type { ReactNode } from 'react';
import { noteTime, type ProspectNote } from '@/lib/prospect-preview';

const managers = ['super_admin', 'manager', 'sales_manager', 'dealer_principal', 'general_manager'];
export const isManagerNote = (entry: ProspectNote) => managers.includes(entry.author_role || '');

export function ActivityNoteCard({ entry, compact = false, children }: { entry: ProspectNote; compact?: boolean; children?: ReactNode }) {
  const manager = isManagerNote(entry);
  const format = (date: string) => compact ? noteTime(date) : new Date(date).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne' });
  const timestamp = entry.date ? format(entry.date) : '';
  return <article className={`rounded-xl border text-xs ${compact ? 'p-2' : 'p-3'} ${manager ? 'border-blue-200 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}>
    <div className="mb-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-slate-600">
      <span className="min-w-0 break-words"><span className="font-semibold text-slate-900">{entry.author}</span>{manager && <strong className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-blue-900">Manager note</strong>} · {(entry.kind || 'note').replaceAll('_', ' ')}</span>
      {timestamp && <time className="ml-auto text-right tabular-nums" dateTime={entry.date}>{timestamp}</time>}
    </div>
    <p className={`whitespace-pre-wrap break-words text-slate-800 ${compact ? 'line-clamp-3' : ''}`}>{entry.note}</p>
    {!compact && entry.edited_at && <p className="mt-1 text-slate-600">Edited by {entry.edited_by_name} · {format(entry.edited_at)}</p>}
    {children}
  </article>;
}
