'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { useRefreshOnResume } from '@/lib/use-refresh-on-resume';

type PriceAlert = { id: string; dealership: string; rego?: string; vehicle: string; offerCount: number };

function ReviewLink({ item }: { item: PriceAlert }) {
  return <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
    <div className="min-w-0 break-words"><strong>{item.vehicle}{item.rego ? ` · ${item.rego}` : ''}</strong><p>{item.dealership} · {item.offerCount} {item.offerCount === 1 ? 'price' : 'prices'}</p></div>
    <a href={`/?tab=appraisals&appraisal=${encodeURIComponent(item.id)}&review=price`} className="inline-flex min-h-11 items-center rounded-lg bg-blue-800 px-3 font-bold text-white hover:bg-blue-900">Review pricing</a>
  </div>;
}

export function TradePriceBanner() {
  const [feed, setFeed] = useState<{ items: PriceAlert[]; total: number }>();
  const [error, setError] = useState(false), [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useRefreshOnResume(refresh);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 15000);
    window.addEventListener('booran:data-changed', refresh);
    return () => { clearInterval(timer); window.removeEventListener('booran:data-changed', refresh); };
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    fetchApi<{ items: PriceAlert[]; total: number }>('/appraisals/prices-received', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted && result.data) { setFeed(result.data); setError(false); } })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [revision]);
  if (!feed?.items.length) return error ? <p className="mb-3 text-sm text-amber-900">Trade-in price alerts are temporarily unavailable. <button type="button" className="min-h-11 font-semibold underline" onClick={refresh}>Retry</button></p> : null;

  const [latest, ...others] = feed.items;
  return <section aria-label="Trade-in prices received" className="mb-4 space-y-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-amber-950">
    <div role="status" aria-live="polite"><h2 className="text-xl font-extrabold">Trade-in price received</h2>
      <p className="mt-1 text-sm">{feed.total} {feed.total === 1 ? 'trade-in needs' : 'trade-ins need'} manager review.</p></div>
    <ReviewLink item={latest} />
    {others.length > 0 && <details><summary className="cursor-pointer text-sm font-bold">See other trade-ins awaiting review</summary>
      <div className="mt-2 space-y-3">{others.map(item => <ReviewLink item={item} key={item.id} />)}</div>
    </details>}
    {feed.total > feed.items.length && <a className="text-sm font-bold underline" href="/?tab=appraisals">Open all appraisals</a>}
  </section>;
}
