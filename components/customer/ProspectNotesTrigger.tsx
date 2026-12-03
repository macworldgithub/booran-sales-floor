'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ActivityNoteCard } from './ActivityNoteCard';
import { newestProspectNotes, noteTime, prospectFollowUp, type ProspectPreview } from '@/lib/prospect-preview';

type Prospect = ProspectPreview & { name: string; dealership?: string; owner_name?: string };

export function ProspectNotesTrigger({ prospect, className, children, onOpen, disabled = false }: {
  prospect: Prospect; className?: string; children?: ReactNode; onOpen: () => void; disabled?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const popup = useRef<HTMLDivElement>(null);
  const keyboardFocus = useRef(false), mouseInside = useRef(false);
  const [visible, setVisible] = useState(false);
  const show = visible && !disabled;

  const leave = () => {
    mouseInside.current = false;
    clearTimeout(timer.current);
    if (!keyboardFocus.current) timer.current = setTimeout(() => setVisible(false), 130);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!show || !trigger.current || !popup.current) return;
    const button = trigger.current, panel = popup.current;
    const place = () => {
      const anchor = button.getBoundingClientRect(), bounds = (button.closest('[data-prospect-row], tr') || button).getBoundingClientRect();
      const gap = 6, margin = 8;
      const below = window.innerHeight - bounds.bottom - gap - margin;
      const above = bounds.top - gap - margin;
      const openAbove = below < panel.scrollHeight && above > below;
      panel.style.left = `${Math.max(margin, Math.min(anchor.left, window.innerWidth - panel.offsetWidth - margin))}px`;
      panel.style.top = openAbove ? '' : `${bounds.bottom + gap}px`;
      panel.style.bottom = openAbove ? `${window.innerHeight - bounds.top + gap}px` : '';
      panel.style.maxHeight = `${Math.max(0, openAbove ? above : below)}px`;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      clearTimeout(timer.current);
      setVisible(false);
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && panel.contains(event.target)) return;
      if (keyboardFocus.current) place();
      else setVisible(false);
    };
    place();
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('keydown', escape);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [show]);

  const notes = show ? newestProspectNotes(prospect) : [];
  const followUp = show ? prospectFollowUp(prospect) : null;
  return <>
    <button ref={trigger} type="button" className={className} disabled={disabled} aria-describedby={show ? id : undefined}
      onPointerEnter={event => {
        if (event.pointerType !== 'mouse') return;
        mouseInside.current = true;
        clearTimeout(timer.current);
        if (!show) timer.current = setTimeout(() => setVisible(true), 350);
      }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') leave(); }}
      onFocus={event => {
        keyboardFocus.current = event.currentTarget.matches(':focus-visible');
        if (keyboardFocus.current) { clearTimeout(timer.current); setVisible(true); }
      }}
      onBlur={() => { keyboardFocus.current = false; if (!mouseInside.current) leave(); }}
      onClick={event => { event.stopPropagation(); clearTimeout(timer.current); setVisible(false); onOpen(); }}>
      {children ?? prospect.name}
    </button>
    {show && createPortal(<div ref={popup} id={id} role="tooltip"
      className="fixed z-40 w-80 max-w-[calc(100vw_-_16px)] space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 shadow-lg"
      onClick={event => event.stopPropagation()}
      onPointerEnter={event => { if (event.pointerType === 'mouse') { mouseInside.current = true; clearTimeout(timer.current); } }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') leave(); }}>
      <header className="border-b border-slate-100 pb-1.5 text-xs">
        <p className="break-words font-bold">{prospect.name}</p>
        <p className="break-words text-slate-600">{[prospect.dealership, prospect.owner_name].filter(Boolean).join(' · ')}</p>
      </header>
      {notes.length ? notes.map((entry, index) => <ActivityNoteCard key={`${entry.id || entry.date}-${index}`} entry={entry} compact />)
        : <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">No notes</p>}
      <section className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-xs">
        {followUp ? <><div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><strong>Next follow-up</strong><time className="ml-auto text-right text-slate-600" dateTime={followUp.date}>{noteTime(followUp.date)}</time></div>
          <p className="mt-1 break-words text-slate-700">{followUp.title || 'Follow up'} · {followUp.status}</p></>
          : <p className="text-slate-600">No follow-up scheduled</p>}
      </section>
    </div>, document.body)}
  </>;
}
