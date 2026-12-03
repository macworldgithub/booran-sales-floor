'use client';
import { useEffect, useState } from 'react';
import { fetchApi } from '@/lib/api';
import { SignedContract, Contract } from './SignedContract';
import { VehicleLookup, VehicleLookupResult } from './VehicleLookup';
import { useAuth } from '@/lib/auth';
import { canUseTrade, type Appraisal } from '@/lib/appraisals';
import { quoteMoney } from '@/lib/vehicle-quotes';
import type { Lead } from '@/lib/types';

type Workflow = {
  sale_readiness?: Lead['sale_readiness'];
  appraisals: Appraisal[];
  deals: { _id: string; status: string; sold_mark?: Lead['sold_mark']; stockNumber?: string; appraisal_id?: string; trade_allowance_cents?: number; exported_at?: string; export_reference?: string; vin?: string; revision?: number; ppsr?: { status: string; reference?: string; error?: string }; contract?: Contract }[];
};
const field = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-sm';
const button = 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';
export function DealWorkflowActions({ leadId, rooftop = '', initialAppraisalId, saleReadiness, onLeadUpdated }: {
  leadId: string; rooftop?: string; initialAppraisalId?: string; saleReadiness?: Lead['sale_readiness']; onLeadUpdated?: (lead: Lead) => void;
}) {
  const { user } = useAuth();
  const manager = ['super_admin', 'manager', 'dealer_principal', 'general_manager', 'sales_manager'].includes(user?.role || '');
  const [open, setOpen] = useState(Boolean(initialAppraisalId)), [workflow, setWorkflow] = useState<Workflow | null>(null), [revision, setRevision] = useState(0);
  const [stockNumber, setStockNumber] = useState(''), [appraisalId, setAppraisalId] = useState(initialAppraisalId || ''), [salePrice, setSalePrice] = useState(''), [cost, setCost] = useState('');
  const [vehicle, setVehicle] = useState<VehicleLookupResult | null>(null);
  const [notes, setNotes] = useState(''), [dealId, setDealId] = useState(''), [when, setWhen] = useState('');
  const [taskTitle, setTaskTitle] = useState(''), [taskDue, setTaskDue] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const readiness = saleReadiness || workflow?.sale_readiness;
  const tradeOptions = workflow?.appraisals.filter(row => !row.submitted_for_valuation_at || canUseTrade(row));
  const linkedDeal = initialAppraisalId ? workflow?.deals.find(row => row.appraisal_id === initialAppraisalId && row.status !== 'cancelled') : undefined;
  const approvedTrade = initialAppraisalId ? workflow?.appraisals.find(row => row._id === initialAppraisalId && canUseTrade(row)) : undefined;
  const saleReady = readiness?.ready === true;
  const saleBlocked = readiness ? `Before completing a sale, complete: ${readiness.missing.join(', ')}.` : 'Refresh customer details to check the requirements for Sold.';
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetchApi<Workflow>(`/leads/${encodeURIComponent(leadId)}/workflows`, { signal: controller.signal }).then(result => { if (!controller.signal.aborted) setWorkflow(result.data || null); }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [leadId, open, revision]);
  const run = async (operation: () => Promise<void>) => { setBusy(true); setError(''); setNotice(''); try { await operation(); setRevision(value => value + 1); setNotice('Saved.'); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); } };
  const post = (path: string, body: unknown, method = 'POST') => fetchApi(path, { method, body: JSON.stringify(body) });
  const completeDeal = (dealId: string) => run(async () => {
    const result: { success: boolean; lead?: Lead } = await post(`/deals/${dealId}/status`, { status: 'completed' }, 'PATCH');
    if (result.lead) onLeadUpdated?.(result.lead);
  });
  const number = (value: string) => { const amount = Number(value); if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a valid amount.'); return amount; };
  return <section className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
    <button type="button" className="font-semibold" onClick={() => setOpen(!open)}>{open ? 'Hide deal and delivery actions' : 'Create deal, delivery or follow-up'}</button>
    {open && <>
      {error && <p role="alert" className="text-red-700">{error}</p>}{notice && <p role="status" className="text-emerald-700">{notice}</p>}
      {!workflow && !error && <p>Loading linked records…</p>}
      <div className="space-y-2 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Customer trade-ins</h3>
          <a className={button} href={`/?tab=appraisals&newTradeFor=${encodeURIComponent(leadId)}`}>New Trade-In</a>
        </div>
        {workflow?.appraisals.map(row => <a key={row._id} className="block rounded bg-slate-50 p-2 underline"
          href={`/?tab=appraisals&appraisal=${encodeURIComponent(row._id)}`}>
          {[row.rego || row.vin, row.make, row.model, row.workflow_status?.replaceAll('_', ' '),
            row.valuation ? quoteMoney(row.valuation.amount_cents) : ''].filter(Boolean).join(' · ')}
        </a>)}
      </div>
      {!saleReady && <p className="text-xs text-amber-800">{saleBlocked}</p>}
      <fieldset disabled={busy || !workflow} className="space-y-3">
        <h3 className="font-bold">Register deal</h3>
        {linkedDeal && <p role="status" className="rounded-lg bg-blue-50 p-2">This trade is linked to {linkedDeal.stockNumber || 'the deal shown below'}.</p>}
        {initialAppraisalId && !linkedDeal && (approvedTrade
          ? <p className="text-slate-600">Select the vehicle the customer is buying. The approved trade allowance is {quoteMoney(approvedTrade.valuation!.amount_cents)}.</p>
          : <p role="status">Manager approval is required to add this trade to a deal.</p>)}
        <label className="block">Stock number<input className={field} value={stockNumber} onChange={e => setStockNumber(e.target.value)} placeholder="An available vehicle at this dealership" /></label>
        <label className="block">Related trade appraisal<select className={field} value={appraisalId} disabled={Boolean(initialAppraisalId)} onChange={e => setAppraisalId(e.target.value)}><option value="">Automatically link the only active trade</option><option value="none">No trade for this deal</option>{tradeOptions?.map(row => <option key={row._id} value={row._id}>{row.rego || row.vin}{row.valuation ? ` · ${quoteMoney(row.valuation.amount_cents)}` : ''}</option>)}</select></label>
        <details className="space-y-2 rounded-lg border border-slate-200 p-2.5">
          <summary className="cursor-pointer font-semibold text-slate-800">Vehicle without a stock number</summary>
          <VehicleLookup rooftop={rooftop} onResult={setVehicle} />
          {vehicle && (
            <div className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  {[vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(' ') || 'Vehicle Details'}
                </span>
                <button type="button" className="text-red-600 hover:underline" onClick={() => setVehicle(null)}>
                  Clear vehicle
                </button>
              </div>
              <p className="text-slate-600">
                {[vehicle.rego ? `Rego: ${vehicle.rego} (${vehicle.state || 'VIC'})` : null, vehicle.vin ? `VIN: ${vehicle.vin}` : null, vehicle.bodyType, vehicle.colour].filter(Boolean).join(' · ')}
              </p>
              <div className="flex flex-wrap gap-1 pt-0.5">
                {vehicle.registration?.status && (
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${vehicle.registration.status === 'REGISTERED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                    {vehicle.registration.status} {vehicle.registration.expiryDate ? `(Exp: ${vehicle.registration.expiryDate})` : ''}
                  </span>
                )}
                {vehicle.riskFlags?.isStolen && (
                  <span className="inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800">
                    🚨 STOLEN
                  </span>
                )}
                {vehicle.riskFlags?.isWrittenOff && (
                  <span className="inline-block rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                    ⚠️ WOVR
                  </span>
                )}
              </div>
            </div>
          )}
        </details>
        <div className="grid gap-2 sm:grid-cols-2"><label>Sale price (AUD)<input className={field} type="number" min={0} step="0.01" value={salePrice} onChange={e => setSalePrice(e.target.value)} /></label>{(manager || user?.viewCost) && <label>Cost (AUD)<input className={field} type="number" min={0} step="0.01" value={cost} onChange={e => setCost(e.target.value)} /></label>}</div>
        <label className="block">Deal / delivery notes<textarea className={field} maxLength={3000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        <button type="button" className={button} disabled={Boolean(linkedDeal || initialAppraisalId && !approvedTrade || !stockNumber.trim() && !vehicle?.vin)} onClick={() => run(async () => {
          await post(`/leads/${encodeURIComponent(leadId)}/deals`, { ...(stockNumber.trim() ? { stockNumber } : vehicle || {}), ...(appraisalId === 'none' ? { withoutAppraisal: true } : appraisalId ? { appraisalId } : {}), ...(salePrice !== '' ? { salePrice: number(salePrice) } : {}), ...(cost !== '' ? { cost: number(cost) } : {}), notes });
          setStockNumber(''); setVehicle(null); setSalePrice(''); setCost('');
        })}>Register deal</button>
        {workflow?.deals.map(deal => <div key={deal._id} className="space-y-2 rounded-lg bg-slate-50 p-3"><p className="font-semibold">Deal {deal.stockNumber || deal._id} · {deal.status}</p>{deal.sold_mark && <p className="text-xs text-slate-600">Completed by {deal.sold_mark.name} on <time dateTime={deal.sold_mark.at}>{new Date(deal.sold_mark.at).toLocaleString('en-AU', { timeZone: 'Australia/Melbourne', dateStyle: 'medium', timeStyle: 'medium' })}</time> (Melbourne time)</p>}{deal.ppsr && <p>PPSR · {deal.ppsr.status} {deal.ppsr.reference} {deal.ppsr.error}</p>}{deal.vin && <button type="button" className={button} disabled={busy} onClick={() => run(async () => { const result = await fetchApi<{ status: string; error?: string }>(`/leads/${leadId}/ppsr`, { method: 'POST', body: JSON.stringify({ dealId: deal._id }) }); if (result.data?.status === 'error') { setRevision(value => value + 1); throw new Error(result.data.error || 'PPSR unavailable.'); } })}>Check deal PPSR</button>}{deal.status !== 'cancelled' && manager && <SignedContract leadId={leadId} dealId={deal._id} contract={deal.contract} onSaved={() => setRevision(value => value + 1)} />}{deal.status === 'registered' && !deal.contract && !deal.exported_at && <label className="block">Linked trade<select className={field} disabled={busy} value={deal.appraisal_id || ''} onChange={e => { const selected = e.target.value; if (selected) void run(async () => { await post(`/leads/${leadId}/deals/${deal._id}/appraisal`, { appraisalId: selected, revision: deal.revision ?? 0 }, 'PATCH'); }); }}><option value="">Select related appraisal</option>{tradeOptions?.map(row => <option key={row._id} value={row._id}>{row.rego || row.vin}</option>)}</select></label>}{deal.trade_allowance_cents != null && <p>Approved trade allowance · {quoteMoney(deal.trade_allowance_cents)}</p>}{deal.exported_at && <p>Submitted to DMS · {deal.export_reference}</p>}{manager && deal.status === 'registered' && <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy || !saleReady} title={!saleReady ? saleBlocked : undefined} onClick={() => { if (!saleReady) { setError(saleBlocked); return; } void completeDeal(deal._id); }}>Complete deal</button><button type="button" className={button} onClick={() => run(async () => { await post(`/deals/${deal._id}/status`, { status: 'cancelled' }, 'PATCH'); })}>Cancel deal</button></div>}{manager && deal.status !== 'cancelled' && !deal.exported_at && <button className={button} type="button" onClick={() => run(async () => { await post(`/deals/${deal._id}/export`, {}); })}>Submit to DMS</button>}</div>)}
        <h3 className="border-t pt-3 font-bold">Book delivery</h3>
        <label className="block">Completed deal<select className={field} value={dealId} onChange={e => setDealId(e.target.value)}><option value="">Choose completed deal</option>{workflow?.deals.filter(row => row.status === 'completed').map(row => <option key={row._id} value={row._id}>{row.stockNumber || row._id}</option>)}</select></label>
        <label className="block">Delivery time (your local time)<input className={field} type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></label>
        <button className={button} type="button" disabled={!dealId || !Number.isFinite(Date.parse(when))} onClick={() => run(async () => { await post(`/leads/${encodeURIComponent(leadId)}/deliveries`, { dealId, when: new Date(when).toISOString(), notes }); })}>Book delivery</button>
        {manager && <><h3 className="border-t pt-3 font-bold">Assign customer follow-up</h3><label className="block">Task title<input className={field} value={taskTitle} maxLength={200} onChange={e => setTaskTitle(e.target.value)} /></label><label className="block">Due (your local time)<input className={field} type="datetime-local" value={taskDue} onChange={e => setTaskDue(e.target.value)} /></label><button className={button} type="button" disabled={!taskTitle.trim() || !Number.isFinite(Date.parse(taskDue))} onClick={() => run(async () => { await post(`/leads/${encodeURIComponent(leadId)}/tasks`, { title: taskTitle, dueAt: new Date(taskDue).toISOString(), notes }); setTaskTitle(''); })}>Assign follow-up to lead owner</button></>}
      </fieldset>
    </>}
  </section>;
}
