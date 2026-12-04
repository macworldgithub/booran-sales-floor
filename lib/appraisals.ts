import { fetchApi } from './api';

export type Partner = { _id: string; dealership: string; kind: 'dealer' | 'wholesaler'; name: string; company: string; email: string; phone: string; licence: string; notes: string; active: boolean; revision: number; source?: string; valuation_role?: '' | 'valuer' | 'manager' };
export type Offer = { id: string; partner_id: string; name: string; company?: string; amount_cents: number; notes: string; recorded_by?: string; createdAt: string; round?: number };
export type TradePhotoAssessment = { id: string; condition: 'clear' | 'damage' | 'unchecked'; notes: string; reviewer?: string; reviewed_at?: string };
export type PartnerAppraisal = {
  submissionId: string; schemaVersion: string; source: 'south_morang_buyers'; status: 'completed_verified'; createdAt: string; completedAt: string;
  customer: { name: string; phone: string; email?: string; postcode: string };
  vehicle: { category: string; condition: string; make: string; model: string; year: number; registration?: string; odometer?: number; odometerUnit: 'km';
    description?: string; askingPrice?: number; currency: 'AUD'; vin?: string; variant?: string; colour?: string; transmission?: string; fuel?: string };
  verification: { method: 'sms_link_possession'; smsSentAt: string; verifiedAt: string };
  consent: Record<'enquiry' | 'completion', { accepted: true; timestamp: string; version: string }>;
  photos: { id: string; filename: string; contentType: string; byteSize: number; createdAt: string; section?: string }[];
};
export type Appraisal = {
  _id: string; lead_id: string; dealership: string; rego: string; vin: string; make: string; model: string; year?: number;
  notes: string; odometer?: number; workflow_status?: string; revision?: number; createdAt: string;
  source?: string; external_submission_id?: string; registration_state?: string;
  partner_submission?: PartnerAppraisal;
  variant?: string; colour?: string; transmission?: string; fuel?: string;
  riskFlags?: { isWrittenOff?: boolean; isStolen?: boolean };
  wovr_status?: 'recorded' | 'clear' | 'unavailable';
  registration?: { status?: string; expiryDate?: string };
  vehicle_specifications?: Record<string, string | number>;
  trade_review?: { vehicle: string; photos: string };
  trade_photo_findings?: TradePhotoAssessment[];
  trade_photo_reviews?: TradePhotoAssessment[];
  ai_summary?: string; submitted_for_valuation_at?: string; valuation_round?: number; valuation_state?: 'awaiting_offers' | 'approved';
  valuation_requests?: { id: string; name: string; role: string; round: number; requested_at: string; expires_at: string; delivery_status?: string }[];
  inspection?: { section: string; condition: string; notes: string; photos: { id: string; name: string; photo_hash?: string }[] }[];
  ppsr?: { status: string; reference?: string; error?: string };
  offers?: Offer[]; offer_requests?: { id: string; name: string; company?: string; status: string }[];
  final_offer?: Offer; licence?: { id: string; name: string }[];
  valuation?: { amount_cents: number; gross_amount_cents?: number; buffer_cents?: number; valued_by_name: string; valued_by: string; valued_at: string };
  internal_drives?: { id: string; status: string; driver: string; started_at: string; start_odometer: number; end_odometer?: number; distance_km?: number; duration_seconds?: number; start_notes?: string; end_notes?: string }[];
  internalDrive?: { when: string; notes: string; driver: string };
  loanCar?: { signer: string; signedAt: string; terms: string };
};
export const wovrOutcome = (status: Appraisal['wovr_status'], flags?: Appraisal['riskFlags']) =>
  status === 'recorded' || flags?.isWrittenOff === true ? 'Write-off recorded'
    : status === 'clear' ? 'No write-off recorded' : status === 'unavailable' ? 'Unavailable' : 'No result recorded';
export const ppsrOutcome = (result: Appraisal['ppsr']) =>
  result?.status === 'clear' ? 'Clear' : result?.status === 'encumbered' ? 'Encumbrance recorded'
    : result?.status === 'error' ? 'Unavailable' : 'No result recorded';
export const canUseTrade = (row: Appraisal) => !!row.valuation && !['lost','archived','traded'].includes(row.workflow_status || '') &&
  (row.valuation_state === 'approved' || !row.submitted_for_valuation_at && row.workflow_status === 'valued');
export type Archive = { _id: string; source_id: string; kind: string; dealership: string; createdAt: string; source_sha256: string; summary?: { rego?: string; vin?: string; customer?: string; make?: string; model?: string; name?: string }; raw?: Record<string, unknown>; media: { id: string; name: string; size: number }[] };
const query = (params: Record<string, string | number>) => new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)])).toString();
export const appraisalApi = {
  list: (params: Record<string, string | number>, options?: RequestInit) => fetchApi<Appraisal[]>(`/appraisals?${query(params)}`, options),
  partners: (params: Record<string, string | number>, options?: RequestInit) => fetchApi<Partner[]>(`/appraisal-partners?${query(params)}`, options),
  archive: (params: Record<string, string | number>, options?: RequestInit) => fetchApi<Archive[]>(`/iappraise/archive?${query(params)}`, options),
};
export const stages = ['draft', 'ready', 'awaiting_offers', 'valued', 'traded', 'lost', 'archived'];
export function saveJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function uploadInspection(leadId: string, file: File, purpose = 'inspection') {
  const contract = purpose === 'contract';
  const maxMb = contract || purpose === 'inspection' ? 20 : 2;
  if ((!file.type.startsWith('image/') && !(contract && file.type === 'application/pdf')) || file.size > maxMb * 1024 * 1024) throw new Error(contract ? 'Choose a PDF or contract image up to 20 MB.' : `Choose an inspection photo up to ${maxMb} MB.`);
  const base = `/leads/${encodeURIComponent(leadId)}/media`;
  const prepared = await fetchApi<{ id: string; upload: { chunk_size: number } }>(base, { method: 'POST', body: JSON.stringify({ name: file.name, size: file.size, content_type: file.type, visibility: 'private', purpose }) });
  const media = prepared.data;
  if (!media || !Number.isSafeInteger(media.upload.chunk_size) || media.upload.chunk_size < 1 || media.upload.chunk_size > 2 * 1024 * 1024) throw new Error('Invalid photo upload configuration.');
  for (let offset = 0; offset < file.size; offset += media.upload.chunk_size) {
    const chunk = file.slice(offset, offset + media.upload.chunk_size);
    const result = await fetchApi<{ next_offset: number }>(`${base}/${encodeURIComponent(media.id)}/content?offset=${offset}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: chunk, timeoutMs: 90000 });
    if (result.data?.next_offset !== offset + chunk.size) throw new Error('The photo upload was interrupted. Select the photo again to retry.');
  }
  await fetchApi(`${base}/${encodeURIComponent(media.id)}/complete`, { method: 'POST', body: '{}' });
  return { id: media.id, name: file.name };
}
