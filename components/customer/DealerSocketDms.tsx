'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchApi } from '@/lib/api';

type DmsStatus = {
  status: 'ready' | 'submitting' | 'posted' | 'queued' | 'unconfirmed' | 'rejected';
  configured?: boolean;
  dmsNumber?: string;
  message?: string;
};

const button = 'min-h-10 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';

export function DealerSocketDms({ leadId }: { leadId: string }) {
  const endpoint = `/leads/${encodeURIComponent(leadId)}/dealersocket-dms`;
  const [status, setStatus] = useState<DmsStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  const locked = useRef(false);
  const waiting = !busy && status?.status === 'submitting';

  useEffect(() => {
    const controller = new AbortController();
    const read = () => {
      if (locked.current) return;
      void fetchApi<DmsStatus>(endpoint, { signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted && !locked.current && data) setStatus(data);
      }).catch((reason: Error) => {
        if (!controller.signal.aborted) setError(reason.message);
      });
    };
    read();
    const timer = waiting ? window.setInterval(read, 5000) : undefined;
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [endpoint, revision, waiting]);

  async function act(check: boolean) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setConfirming(false);
    setError('');
    try {
      const result = await fetchApi<DmsStatus>(check ? `${endpoint}/check` : endpoint, {
        method: 'POST',
        body: JSON.stringify(check ? {} : { confirm: true }),
        timeoutMs: 90000,
        notifyDataChanged: false,
      });
      if (result.data) setStatus(previous => ({ ...result.data!, configured: previous?.configured }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'DealerSocket did not confirm the request.');
      refresh(value => value + 1);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const canPush = status?.configured && (status.status === 'ready' || status.status === 'rejected');
  const canCheck = status?.configured && (status.status === 'queued' || status.status === 'unconfirmed');
  return <section aria-label="DealerSocket DMS" className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
    {status?.status === 'posted' && <p role="status" className="font-semibold text-emerald-800">DealerSocket DMS deal {status.dmsNumber}</p>}
    {status?.message && <p role="status" className="text-slate-700">{status.message}</p>}
    {(busy || waiting) && <p role="status" className="text-slate-600">Waiting for DealerSocket…</p>}
    {error && <div role="alert" className="flex flex-wrap gap-2 text-red-700">
      <span>{error}</span>
      <button type="button" className="underline" onClick={() => { setError(''); refresh(value => value + 1); }}>Refresh status</button>
    </div>}
    {status?.configured === false && status.status !== 'posted' && <p className="text-slate-600">DealerSocket posting is unavailable.</p>}
    {canCheck && <button type="button" className={button} disabled={busy} onClick={() => void act(true)}>Check DealerSocket status</button>}
    {confirming ? <div className="space-y-2">
      <p>This will post the opportunity to the dealership’s DMS.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={button} disabled={!canPush || busy} onClick={() => void act(false)}>Confirm push to DMS</button>
        <button type="button" className="min-h-10 px-2 font-semibold" onClick={() => setConfirming(false)}>Cancel</button>
      </div>
    </div> : status?.status !== 'posted' && !canCheck && !waiting &&
      <button type="button" className={button} disabled={!canPush || busy} onClick={() => setConfirming(true)}>Push to DMS / Deal</button>}
  </section>;
}
