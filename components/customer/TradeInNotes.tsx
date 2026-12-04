'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchApi } from '@/lib/api';

type Recognition = {
  lang: string;
  continuous: boolean;
  onresult: (event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

export function TradeInNotes({ leadId, notes, setNotes, field }: {
  leadId: string; notes: string; setNotes: (notes: string) => void; field: string;
}) {
  const current = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => () => { const session = current.current; current.current = null; session?.abort(); }, []);

  async function summarise(text: string) {
    if (!text.trim()) return;
    setBusy(true);
    setSummary('');
    setNotice('');
    try {
      const result = await fetchApi<{ summary: string }>(`/leads/${encodeURIComponent(leadId)}/appraisals/summarise-notes`, {
        method: 'POST', body: JSON.stringify({ notes: text }), timeoutMs: 25000, notifyDataChanged: false,
      });
      setSummary(result.data?.summary || '');
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  function dictate() {
    if (current.current) { current.current.stop(); return; }
    const browser = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Speech = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Speech) { setNotice('Use your keyboard microphone to dictate into the notes field, or type your notes.'); return; }
    const session = new Speech();
    current.current = session;
    let transcript = '';
    session.lang = 'en-AU';
    session.continuous = true;
    session.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length; index++) transcript += ` ${event.results[index][0].transcript}`;
      setNotes([notes.trim(), transcript.trim()].filter(Boolean).join('\n').slice(0, 5000));
    };
    session.onerror = () => setNotice('Dictation was interrupted. You can continue typing in the notes field.');
    session.onend = () => {
      if (current.current !== session) return;
      current.current = null;
      setListening(false);
      if (transcript.trim()) void summarise([notes.trim(), transcript.trim()].filter(Boolean).join('\n').slice(0, 5000));
    };
    setNotice('');
    try { session.start(); setListening(true); }
    catch { current.current = null; setNotice('Microphone access is unavailable. You can still type notes.'); }
  }

  return <section className="space-y-2 rounded-lg border border-slate-200 p-3">
    <label className="block font-semibold">Staff condition notes for valuers<textarea className={field} maxLength={5000}
      value={notes} onChange={event => { setNotes(event.target.value); setSummary(''); }} readOnly={listening} /></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded border px-3" disabled={busy} onClick={dictate}>{listening ? 'Stop dictation' : 'Dictate notes'}</button>
      <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-40" disabled={listening || busy || !notes.trim()} onClick={() => void summarise(notes)}>{busy ? 'Summarising…' : 'Summarise notes'}</button>
    </div>
    {notice && <p role="status" className="text-sm text-slate-700">{notice}</p>}
    {summary && <div className="rounded bg-blue-50 p-3 text-sm"><p className="font-semibold">Review AI summary</p><p className="whitespace-pre-wrap">{summary}</p>
      <button type="button" className="min-h-11 font-semibold underline" onClick={() => { setNotes(summary); setSummary(''); }}>Use summary</button></div>}
  </section>;
}
