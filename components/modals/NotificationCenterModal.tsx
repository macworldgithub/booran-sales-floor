'use client';

import type { UnifiedSummary } from '@/lib/types';
import { useDialog } from '@/lib/use-dialog';

import React, { useState } from 'react';
import { X, Bell, MessageSquare } from 'lucide-react';
import type { SmsReplyFeed, SmsReplyNotification } from '@/lib/sms-notifications';
import type { TradeInAlert } from '@/lib/use-trade-in-alerts';
import type { LeadAlert } from '@/lib/use-manager-note-alerts';

interface NotificationCenterModalProps {
  summary: UnifiedSummary | null;
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: string) => void;
  sms?: SmsReplyFeed | null;
  smsError?: string;
  smsLoading?: boolean;
  unreadOnly?: boolean;
  onUnreadOnlyChange?: (value: boolean) => void;
  onOpenReply?: (reply: SmsReplyNotification) => Promise<void>;
  onReadReply?: (id: string) => Promise<void>;
  onReadAll?: () => Promise<void>;
  onReadAllNotifications?: () => Promise<void>;
  onReadShowroomAlert?: (id: string) => void;
  onRefresh?: () => void;
  page?: number;
  totalPages?: number;
  onPageChange?: (page: number) => void;
  tradeAlerts?: TradeInAlert[];
  tradeError?: string;
  onOpenTradeAlert?: (alert: TradeInAlert) => Promise<void>;
  onReadTradeAlert?: (id: string) => Promise<void>;
  managerNotes?: LeadAlert[];
  managerNoteTotal?: number;
  managerNoteError?: string;
  onOpenManagerNote?: (alert: LeadAlert) => Promise<void>;
  onReadManagerNote?: (id: string) => Promise<void>;
  approvedTrades?: LeadAlert[];
  onOpenApprovedTrade?: (alert: LeadAlert) => Promise<void>;
  onReadApprovedTrade?: (id: string) => Promise<void>;
  assignments?: { items: LeadAlert[]; total: number; error: string; read: (id: string) => Promise<void> };
  onOpenAssignment?: (alert: LeadAlert) => Promise<void>;
}

export function NotificationCenterModal({
  summary,
  isOpen,
  onClose,
  onNavigateTab,
  sms, smsError, smsLoading = false, unreadOnly = true, onUnreadOnlyChange, onOpenReply, onReadReply, onReadAll, onReadAllNotifications, onReadShowroomAlert, onRefresh,
  page = 1, totalPages = 0, onPageChange,
  tradeAlerts = [], tradeError, onOpenTradeAlert, onReadTradeAlert,
  managerNotes = [], managerNoteTotal = 0, managerNoteError, onOpenManagerNote, onReadManagerNote,
  approvedTrades = [], onOpenApprovedTrade, onReadApprovedTrade,
  assignments, onOpenAssignment,
}: NotificationCenterModalProps) {
  const dialogRef = useDialog(isOpen, onClose);
  const [busy, setBusy] = useState(''), [actionError, setActionError] = useState('');
  const run = async (id: string, action: () => Promise<void>) => {
    if (busy) return; setBusy(id); setActionError('');
    try { await action(); } catch (reason) { setActionError((reason as Error).message); }
    finally { setBusy(''); }
  };

  if (!isOpen) return null;

  const notifications = [
    ...(summary?.inventory.openActionItems ? [{ id: 'open-actions', title: 'Inventory Actions Need Attention', body: `${summary.inventory.openActionItems.toLocaleString()} open action items in the selected locations.`, tab: 'action-items' }] : []),
    ...(summary?.crm.newLeads ? [{ id: 'new-leads', title: 'New Leads', body: `${summary.crm.newLeads.toLocaleString()} new leads in the selected locations.`, tab: 'leads' }] : []),
    ...(summary?.inventory.agingOver90Days ? [{ id: 'aging-stock', title: 'Aged Stock', body: `${summary.inventory.agingOver90Days.toLocaleString()} vehicles have been in stock for more than 90 days in the selected locations.`, tab: 'inventory' }] : []),
  ];
  const markRead = (id: string, label: string, action?: (id: string) => void | Promise<void>) => action && (
    <button type="button" disabled={Boolean(busy)} aria-label={`Mark as read: ${label}`}
      onClick={() => run(`read-${id}`, async () => { await action(id); })}
      className="min-h-11 shrink-0 px-2 text-xs font-bold text-blue-800 disabled:opacity-50">
      {busy === `read-${id}` ? 'Marking read…' : 'Mark as Read'}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={onClose} />
      <div ref={dialogRef} data-app-dialog role="dialog" aria-modal="true" aria-label="NotificationCenter" tabIndex={-1} className="relative w-full max-w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-10 max-h-[92dvh] sm:max-h-[85dvh] flex flex-col animate-in fade-in slide-in-from-bottom-4 sm:zoom-in-95">
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-red-600" />
            <h3 className="text-sm font-bold text-slate-900">Notifications & Alerts</h3>
          </div>
          <button aria-label="Close notifications" onClick={onClose} className="min-h-11 min-w-11 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors flex items-center justify-center">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1">
          {onReadAllNotifications && <button type="button" disabled={Boolean(busy) || !Boolean(assignments?.total || managerNoteTotal || approvedTrades.length || tradeAlerts.length || sms?.unreadCount || notifications.length)}
            onClick={() => run('all-notifications', onReadAllNotifications)}
            className="min-h-11 rounded-lg border border-blue-200 px-3 text-xs font-bold text-blue-800 disabled:opacity-50">
            {busy === 'all-notifications' ? 'Marking read…' : 'Mark All as Read'}
          </button>}
          {assignments?.error && <p role="alert" className="text-sm text-red-700">Unable to load assignments. <button type="button" className="font-semibold underline" onClick={onRefresh}>Retry</button></p>}
          {assignments && assignments.total > 0 && onOpenAssignment && <section aria-label="New assignments" className="space-y-2">
            <h4 className="text-sm font-bold">New assignments ({assignments.total} unread)</h4>
            {assignments.items.map(alert => <div key={alert._id} className="rounded-xl border border-blue-200 bg-blue-50">
              <button type="button" disabled={Boolean(busy)} className="min-h-11 w-full px-3 pt-3 text-left" onClick={() => run(alert._id, () => onOpenAssignment(alert))}>
                <span className="block break-words text-sm font-semibold">{alert.title} · {alert.customer || 'Customer'}</span>
                <span className="mt-1 block break-words text-xs text-slate-700">{alert.dealership}{alert.assigned_by_name ? ` · Assigned by ${alert.assigned_by_name}` : ''} · {new Date(alert.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne' })}</span>
                <span className="mt-1 block text-xs font-bold text-blue-800">Open customer</span>
              </button>
              {markRead(alert._id, alert.customer || alert.title, assignments.read)}
            </div>)}
            {assignments.total > assignments.items.length && <p className="text-xs text-slate-600">Showing the latest {assignments.items.length} unread assignments.</p>}
          </section>}
          {managerNoteError && <p role="alert" className="text-sm text-red-700">{managerNoteError}</p>}
          {!!managerNoteTotal && <section aria-label="Manager note notifications" className="space-y-2">
            <h4 className="text-sm font-bold">Manager note changes ({managerNoteTotal} unread)</h4>
            {managerNotes.map(alert => <div key={alert._id} className="rounded-xl border border-blue-200 bg-blue-50">
              <button type="button" disabled={Boolean(busy)} className="min-h-11 w-full p-3 text-left" onClick={() => { if (onOpenManagerNote) void run(alert._id, () => onOpenManagerNote(alert)); }}>
                <span className="block text-sm font-semibold">{alert.title}</span>
                <span className="mt-1 block text-xs">{alert.dealership} · {new Date(alert.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne' })}</span>
                <span className="mt-1 block text-xs font-bold text-blue-800">Open updated customer notes</span>
              </button>
              {markRead(alert._id, alert.title, onReadManagerNote)}
            </div>)}
            {managerNoteTotal > managerNotes.length && <p className="text-xs text-slate-600">Showing the latest {managerNotes.length} unread changes.</p>}
          </section>}
          {approvedTrades.length > 0 && <section aria-label="Approved trade-ins" className="space-y-2">
            <h4 className="text-sm font-bold">Approved trade-ins</h4>
            {approvedTrades.map(alert => <div key={alert._id} className="rounded-xl border border-emerald-200 bg-emerald-50">
              <button type="button" disabled={Boolean(busy)} className="min-h-11 w-full p-3 text-left" onClick={() => {
                if (onOpenApprovedTrade) void run(alert._id, () => onOpenApprovedTrade(alert));
              }}><span className="block text-sm font-semibold">{alert.title}</span><span className="text-xs">{alert.dealership} · Open appraisal</span></button>
              {markRead(alert._id, alert.title, onReadApprovedTrade)}
            </div>)}
          </section>}
          {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
          {tradeError && <p role="alert" className="text-sm text-red-700">{tradeError}</p>}
          {!!tradeAlerts.length && <section aria-label="Service trade opportunities" className="space-y-2"><h4 className="text-sm font-bold">Upcoming service opportunities</h4>{tradeAlerts.map(alert => <div key={alert._id} className="rounded-xl border border-amber-200 bg-amber-50">
            <button type="button" disabled={Boolean(busy)} className="min-h-11 w-full space-y-2 p-3 text-left" onClick={() => { if (onOpenTradeAlert) void run(alert._id, () => onOpenTradeAlert(alert)); }}><span className="block text-sm">{alert.title}</span><span className="block text-xs text-slate-600">{alert.dealership} · Open customer</span></button>
            {markRead(alert._id, alert.title, onReadTradeAlert)}
          </div>)}</section>}
          {onOpenReply && <section aria-label="SMS reply notifications" className="space-y-3">
            <div className="flex items-center justify-between gap-2"><h4 className="flex items-center gap-2 text-sm font-bold"><MessageSquare className="h-4 w-4" />SMS replies{sms ? ` (${sms.unreadCount} unread)` : ''}</h4><button type="button" disabled={smsLoading} onClick={onRefresh} className="min-h-11 px-2 text-xs font-bold text-blue-800 disabled:opacity-50">Refresh</button></div>
            <div className="flex flex-wrap items-center justify-between gap-2"><label className="flex min-h-11 items-center gap-2 text-xs"><input type="checkbox" checked={unreadOnly} onChange={event => onUnreadOnlyChange?.(event.target.checked)} />Unread only</label><button type="button" disabled={Boolean(busy) || !sms?.unreadCount} onClick={() => { if (onReadAll) void run('all', onReadAll); }} className="min-h-11 px-2 text-xs font-bold text-blue-800 disabled:opacity-50">{busy === 'all' ? 'Marking read…' : 'Mark all SMS replies read'}</button></div>
            {(smsError || actionError) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-800">{actionError || smsError}</p>}
            {sms?.warning && <p role="status" className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{sms.warning}</p>}
            {smsLoading && !sms && <p role="status" className="text-xs text-slate-500">Loading SMS replies…</p>}
            {sms && !sms.items.length && <p className="text-sm text-slate-500">{unreadOnly ? 'No unread SMS replies in the selected locations.' : 'No SMS replies in the selected locations.'}</p>}
            {sms?.items.map(reply => <div key={reply.id} className={`rounded-xl border ${reply.read ? 'border-slate-200 bg-slate-50' : 'border-blue-200 bg-blue-50'}`}><button type="button" disabled={Boolean(busy)} onClick={() => void run(reply.id, () => onOpenReply(reply))} className="w-full min-h-11 p-3 text-left space-y-1 disabled:opacity-50">
              <span className="flex items-start justify-between gap-2"><span className="break-words text-sm font-bold">{reply.customer}</span><span className="shrink-0 text-[11px] font-semibold">{reply.read ? 'Read' : 'New reply'}</span></span>
              <span className="block text-[11px] text-slate-500">{reply.dealership} · {new Date(reply.createdAt).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="block whitespace-pre-wrap break-words text-xs text-slate-700">{reply.body}</span>
              <span className="block text-xs font-bold text-blue-800">{busy === reply.id ? 'Opening…' : 'Open conversation'}</span>
            </button>{!reply.read && markRead(reply.id, `SMS from ${reply.customer}`, onReadReply)}</div>)}
            {totalPages > 1 && <div className="flex items-center justify-between gap-2 text-xs"><button className="min-h-11 px-3 text-blue-800 disabled:opacity-50" disabled={page <= 1 || smsLoading} onClick={() => onPageChange?.(page - 1)}>Previous replies</button><span>{page}/{totalPages}</span><button className="min-h-11 px-3 text-blue-800 disabled:opacity-50" disabled={page >= totalPages || smsLoading} onClick={() => onPageChange?.(page + 1)}>Next replies</button></div>}
            <p className="text-[11px] text-slate-500">Replies are checked automatically. Opening a reply marks it read for your account only.</p>
          </section>}
          {!notifications.length && !onOpenReply && <p className="p-4 text-center text-sm text-slate-500">{summary ? 'No alerts in the selected locations.' : 'Load showroom data to view current alerts.'}</p>}
          {onOpenReply && notifications.length > 0 && <h4 className="border-t pt-3 text-xs font-bold text-slate-500">Showroom alerts</h4>}
          {notifications.map((n) => (
            <div key={n.id} className="rounded-xl bg-slate-50 border border-slate-200"><button type="button"
              onClick={() => {
                onNavigateTab(n.tab);
                onClose();
              }}
              className="w-full text-left p-3 rounded-xl hover:bg-slate-100/80 cursor-pointer transition-colors space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">{n.title}</span>

              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">{n.body}</p>
            </button>{markRead(n.id, n.title, onReadShowroomAlert)}</div>
          ))}
        </div>
      </div>
    </div>
  );
}
