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
  const recording = useRef<{ recorder: MediaRecorder; stream: MediaStream; timer: number } | null>(null);
  const alive = useRef(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const session = current.current; current.current = null; session?.abort();
      const active = recording.current; recording.current = null;
      if (active) {
        window.clearTimeout(active.timer);
        active.recorder.onstop = null;
        if (active.recorder.state !== 'inactive') active.recorder.stop();
        active.stream.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  async function summarise(text: string) {
    if (!text.trim()) return;
    setBusy(true);
    setSummary('');
    setNotice('');
    try {
      const result = await fetchApi<{ summary: string }>(`/leads/${encodeURIComponent(leadId)}/appraisals/summarise-notes`, {
        method: 'POST', body: JSON.stringify({ notes: text }), timeoutMs: 25000, notifyDataChanged: false,
      });
      if (alive.current) setSummary(result.data?.summary || '');
    } catch (error) { if (alive.current) setNotice((error as Error).message); }
    finally { if (alive.current) setBusy(false); }
  }

  async function dictate() {
    if (recording.current) { if (recording.current.recorder.state !== 'inactive') recording.current.recorder.stop(); return; }
    if (current.current) { current.current.stop(); return; }
    const mediaFormat = typeof MediaRecorder === 'undefined' ? undefined
      : ['audio/webm', 'audio/mp4', 'audio/ogg'].find(type => MediaRecorder.isTypeSupported(type));
    if (mediaFormat && navigator.mediaDevices?.getUserMedia) {
      setBusy(true);
      let stream: MediaStream | undefined;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive.current) { stream.getTracks().forEach(track => track.stop()); return; }
        const recorder = new MediaRecorder(stream, { mimeType: mediaFormat, audioBitsPerSecond: 64000 });
        const chunks: Blob[] = [];
        const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
        const timer = window.setTimeout(stop, 90000);
        const active = { recorder, stream, timer };
        recording.current = active;
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = async () => {
          window.clearTimeout(timer);
          active.stream.getTracks().forEach(track => track.stop());
          if (recording.current !== active || !alive.current) return;
          recording.current = null;
          setListening(false); setBusy(true);
          try {
            const audio = new Blob(chunks, { type: mediaFormat });
            if (audio.size > 2 * 1024 * 1024) throw new Error('Record a shorter clip or type your notes.');
            const result = await fetchApi<{ transcript: string }>(`/leads/${encodeURIComponent(leadId)}/appraisals/dictation?format=${mediaFormat.split('/')[1]}`, {
              method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: audio, timeoutMs: 45000, notifyDataChanged: false,
            });
            if (!alive.current) return;
            if (!result.data?.transcript) { setNotice('No speech was recognised. Try again or type your notes.'); return; }
            const combined = [notes.trim(), result.data.transcript].filter(Boolean).join('\n').slice(0, 5000);
            setNotes(combined);
            await summarise(combined);
          } catch (error) { if (alive.current) setNotice((error as Error).message); }
          finally { if (alive.current) setBusy(false); }
        };
        recorder.onerror = () => { if (alive.current) setNotice('Recording was interrupted. You can still type your notes.'); stop(); };
        setNotice(''); recorder.start(); setListening(true);
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (recording.current) window.clearTimeout(recording.current.timer);
        recording.current = null;
        if (alive.current) setNotice('Microphone access is unavailable. You can still type your notes.');
      } finally { if (alive.current) setBusy(false); }
      return;
    }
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
      value={notes} onChange={event => { setNotes(event.target.value); setSummary(''); }} readOnly={listening || busy} /></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded border px-3" disabled={busy} onClick={() => void dictate()}>{listening ? 'Stop dictation' : 'Dictate notes'}</button>
      <button type="button" className="min-h-11 rounded border px-3 disabled:opacity-40" disabled={listening || busy || !notes.trim()} onClick={() => void summarise(notes)}>{busy ? 'Summarising…' : 'Summarise notes'}</button>
    </div>
    {notice && <p role="status" className="text-sm text-slate-700">{notice}</p>}
    {summary && <div className="rounded bg-blue-50 p-3 text-sm"><p className="font-semibold">Review AI summary</p><p className="whitespace-pre-wrap">{summary}</p>
      <button type="button" className="min-h-11 font-semibold underline" onClick={() => { setNotes(summary); setSummary(''); }}>Use summary</button></div>}
  </section>;
}
