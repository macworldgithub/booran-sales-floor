'use client';

import { useState } from 'react';
import { Pagination } from '@/components/ui/Pagination';
import { QueryStatus } from '@/components/ui/QueryStatus';
import { getDepartmentDeliveries } from '@/lib/api';
import type { DepartmentRole } from '@/lib/auth';
import { usePaginatedQuery } from '@/lib/use-paginated-query';

export function DepartmentDeliveries({ rooftop, role }: { rooftop: string; role: DepartmentRole }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const limit = 25;
  const { data, pagination, isLoading, error, refresh } = usePaginatedQuery(
    getDepartmentDeliveries, { rooftop, search, page, limit }, setPage,
  );

  return <div className="view-stack space-y-4">
    <div className="page-intro flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-2xl font-bold">{role === 'fleet' ? 'Fleet Deliveries' : 'Delivery Centre'}</h2>
      <label className="text-sm font-medium">Find a delivery
        <input className="ml-2 rounded-lg border border-slate-200 px-3 py-2" placeholder="Stock, deal or RO number"
          value={search} maxLength={200} onChange={event => { setSearch(event.target.value); setPage(1); }} />
      </label>
    </div>
    <QueryStatus error={error} isLoading={isLoading} onRetry={refresh} />
    {!error && !isLoading && data.length === 0 && <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No deliveries found.</p>}
    {data.length > 0 && <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full border-collapse text-left text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3">
        <thead className="bg-slate-50">
          <tr>
            <th scope="col">Dealership</th><th scope="col">Stock</th><th scope="col">Deal</th>
            {role !== 'aftermarket' && <th scope="col">Customer</th>}
            {role === 'fleet' && <th scope="col">Fleet company</th>}
            {role === 'finance' && <th scope="col">Finance approval</th>}
            <th scope="col">Delivery date</th><th scope="col">Repair order</th>
            {role === 'aftermarket' && <th scope="col">Jobs</th>}
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map(row => <tr key={row.id}>
            <td>{row.dealership}</td><td>{row.stockNumber || '—'}</td><td>{row.dealNumber || '—'}</td>
            {role !== 'aftermarket' && <td>{row.customer || '—'}</td>}
            {role === 'fleet' && <td>{row.fleetCompany || '—'}</td>}
            {role === 'finance' && <td>{row.financeApproval || '—'}</td>}
            <td className="whitespace-nowrap">{row.deliveryDate || '—'}</td><td>{row.repairOrder || '—'}</td>
            {role === 'aftermarket' && <td>{row.jobs?.join(', ') || '—'}</td>}
            <td>{row.status?.replaceAll('_', ' ') || '—'}</td>
          </tr>)}
        </tbody>
      </table>
      {pagination && <Pagination currentPage={page} totalPages={pagination.totalPages} totalItems={pagination.total} pageSize={limit}
        onPageChange={setPage} isLoading={isLoading} itemName="deliveries" />}
    </div>}
  </div>;
}
