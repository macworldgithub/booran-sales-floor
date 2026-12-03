import type { Lead } from './types';

export type ProspectNote = NonNullable<Lead['diary_entries']>[number];
export type ProspectPreview = Pick<Lead, 'diary_entries' | 'notes' | 'created_at' | 'source' | 'next_appointment'> & {
  next_action?: Pick<NonNullable<Lead['next_action']>, 'title' | 'due_at' | 'status'> | null;
  next_action_review?: Pick<NonNullable<Lead['next_action_review']>, 'title' | 'due_at' | 'status'> | null;
};

const melbourneDateTime = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'short', timeStyle: 'short' });

export function noteTime(date?: string) {
  const timestamp = Date.parse(date || '');
  return Number.isFinite(timestamp) ? melbourneDateTime.format(timestamp) : '';
}

export function newestProspectNotes(prospect: ProspectPreview): ProspectNote[] {
  const notes = (prospect.diary_entries || []).flatMap((entry, index) => {
    if (!entry?.note?.trim()) return [];
    const date = Date.parse(entry.date);
    return [{ entry, index, date: Number.isFinite(date) ? date : Number.MIN_SAFE_INTEGER }];
  });
  if (!notes.length && prospect.notes?.trim()) return [{ note: prospect.notes, author: prospect.source || 'Sales Floor', date: prospect.created_at || '' }];
  return notes.sort((a, b) => b.date - a.date || b.index - a.index).slice(0, 3).map(({ entry }) => entry);
}

export function prospectFollowUp(prospect: ProspectPreview) {
  const { next_action: action, next_action_review: review, next_appointment: appointment } = prospect;
  if (review?.status === 'pending' && noteTime(review.due_at)) return { title: review.title, date: review.due_at, status: 'Awaiting Manager Approval' };
  if (action && (!action.status || action.status === 'open' || action.status === 'awaiting_approval') && noteTime(action.due_at)) {
    return { title: action.title, date: action.due_at, status: action.status === 'awaiting_approval' ? 'Awaiting Manager Approval' : 'Scheduled' };
  }
  if (appointment && noteTime(appointment.due_at)) return { title: appointment.title, date: appointment.due_at, status: appointment.status };
  return null;
}
