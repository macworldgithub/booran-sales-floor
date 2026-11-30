'use client';

import { useState } from 'react';
import { fetchApi } from '@/lib/api';
import { usePaginatedQuery } from '@/lib/use-paginated-query';
import { quoteMoney, quotePdfUrl, type SavedVehicleQuote } from '@/lib/vehicle-quotes';
import { QueryStatus } from '@/components/ui/QueryStatus';
import { Pagination } from '@/components/ui/Pagination';

const loadQuotes = (params: Record<string, string | number | boolean | undefined | null>, options?: RequestInit) => {
  const id = encodeURIComponent(String(params.id));
  const path = params.scope === 'customer' ? `/leads/${id}/quotes` : `/inventory/vehicles/${id}/quotes`;
  return fetchApi<SavedVehicleQuote[]>(`${path}?page=${params.page}&limit=5`, options);
};

export function VehicleQuoteHistory({ id, scope }: { id: string; scope: 'customer' | 'vehicle' }) {
  const [page, setPage] = useState(1);
  const query = usePaginatedQuery<SavedVehicleQuote>(loadQuotes, { id, scope, page }, setPage);
  return <section aria-label="Saved vehicle quotes" className="space-y-3 rounded-xl border border-slate-200 p-3">
    <h3 className="font-bold">{scope === 'vehicle' ? 'Quotes without a linked customer' : 'Saved vehicle quotes'}</h3>
    <QueryStatus error={query.error} isLoading={query.isLoading} onRetry={query.refresh} />
    {!query.isLoading && !query.error && query.data.length === 0 && <p className="text-sm text-slate-600">No quotes saved.</p>}
    {query.data.map(quote => <article key={quote.id} className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{quote.vehicle.year} {quote.vehicle.make} {quote.vehicle.model} · {quote.vehicle.stockNumber}</p><strong>{quoteMoney(quote.balanceCents)}</strong></div>
      <p className="text-xs text-slate-600">{quote.reference} · {new Date(quote.createdAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Australia/Melbourne' })}</p>
      <div className="flex flex-wrap gap-4 text-xs font-bold text-blue-800">
        <a className="inline-flex min-h-11 items-center underline" href={quotePdfUrl(quote.id)} target="_blank" rel="noopener">Open PDF</a>
        <a className="inline-flex min-h-11 items-center underline" href={quotePdfUrl(quote.id, true)}>Download PDF</a>
        {(['trade','deposit'] as const).flatMap(kind => Array.from({ length: quote.photoCounts[kind] }, (_, index) => <a key={`${kind}-${index}`} className="inline-flex min-h-11 items-center underline" href={`/api/quotes/${encodeURIComponent(quote.id)}/photos/${kind}/${index}`} target="_blank" rel="noopener">{kind === 'trade' ? 'Trade-in' : 'Deposit'} photo {index + 1}</a>))}
      </div>
    </article>)}
    {query.pagination.totalPages > 1 && <Pagination currentPage={page} totalPages={query.pagination.totalPages} totalItems={query.pagination.total} pageSize={5} onPageChange={setPage} itemName="quotes" isLoading={query.isLoading} />}
  </section>;
}
