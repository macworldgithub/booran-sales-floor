import {
  Lead,
  Vehicle,
  ActionItem,
  Rooftop,
  FeedLog,
  CsvSyncResult,
  Appointment,
  StaffMember,
  UnifiedSummary,
  CustomerMedia,
  CustomerMessage,
  CustomerMessageHistory,
  CustomerHistoryData,
  CustomerBusinessData,
  BusinessSearchHit,
} from './types';

import type { RecordingDetails } from './video-recording';

let sessionGeneration = 0;
type RecordingUpload = { id: string; chunkSize: number; offset: number; generation: number };
const recordingUploads = new WeakMap<File, Map<string, RecordingUpload>>();
export function advanceSessionGeneration() { sessionGeneration += 1; }
export function getSessionGeneration() { return sessionGeneration; }

// Same-origin proxy keeps the HttpOnly session cookie on the frontend origin.
export function getBaseUrl(): string { return '/api'; }

export async function fetchApi<T>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number; notifyDataChanged?: boolean } = {}
): Promise<{ success: boolean; data?: T; message?: string; pagination?: import('./use-paginated-query').PageMetadata; error?: string }> {
  const requestGeneration = sessionGeneration;
  const { timeoutMs = 20000, notifyDataChanged = true, ...requestOptions } = options;
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');


  try {
    const baseUrl = getBaseUrl();
    const response = await fetch(`${baseUrl}${endpoint}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      ...requestOptions,
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      headers,
    });

    const json = await response.json().catch(() => null);
    if (requestGeneration === sessionGeneration && response.status === 401 && endpoint !== '/auth/login' && typeof window !== 'undefined') window.dispatchEvent(new Event('booran:unauthorized'));
    if (!response.ok || json?.success === false) {
      const error = new Error(json?.message || json?.error || `Request failed (${response.status}). Please retry.`) as Error & { status: number; mergeRequested?: boolean; existingLeadId?: string };
      error.status = response.status;
      error.mergeRequested = json?.mergeRequested === true;
      error.existingLeadId = json?.existingLeadId;
      throw error;
    }
    if (!json || Array.isArray(json) || json.success !== true) throw new Error('The server returned an invalid response. Please retry.');
    const method = (options.method || 'GET').toUpperCase();
    const uploadChunk = method === 'PUT' && /^\/leads\/[^/]+\/media\/[^/]+\/content\?offset=/.test(endpoint);
    if (notifyDataChanged && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !uploadChunk && !endpoint.startsWith('/auth/') && typeof window !== 'undefined') window.dispatchEvent(new Event('booran:data-changed'));
    return json;
  } catch (err: any) {
    if (err?.name === 'TimeoutError') throw new Error('The request took too long. Please retry.');
    if (!options.signal?.aborted) console.error(`API Error on ${endpoint}:`, err);
    throw err;
  }
}

export class MergeUnconfirmedError extends Error {
  constructor() {
    super('The merge hasn’t been confirmed yet. It may still be processing.');
  }
}

function mergeResult(lead: Lead, generation: number) {
  if (generation !== sessionGeneration) throw new DOMException('The session changed.', 'AbortError');
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('booran:data-changed'));
  return lead;
}

async function checkCustomerMerge(primaryId: string, duplicateId: string) {
  const generation = sessionGeneration;
  const endpoint = `/leads/${encodeURIComponent(primaryId)}/merge-status?duplicateId=${encodeURIComponent(duplicateId)}`;
  const result = await fetchApi<Lead | null>(endpoint, { timeoutMs: 5000 }).catch((error: Error & { status?: number }) => {
    if (error.name === 'AbortError' || [401, 403, 409].includes(error.status ?? 0)) throw error;
    throw new MergeUnconfirmedError();
  });
  if (!result.data) throw new MergeUnconfirmedError();
  return mergeResult(result.data, generation);
}

async function mergeCustomer(primaryId: string, duplicateId: string) {
  const generation = sessionGeneration;
  try {
    const result = await fetchApi<Lead>(`/leads/${encodeURIComponent(primaryId)}/merge`, {
      method: 'POST', body: JSON.stringify({ duplicateId, confirmSameCustomer: true }),
      timeoutMs: 90000, notifyDataChanged: false,
    });
    if (result.data) return mergeResult(result.data, generation);
  } catch (error) {
    const { status, name } = error as Error & { status?: number };
    if (name === 'AbortError' || (status && status < 500 && status !== 408)) throw error;
  }
  if (generation !== sessionGeneration) throw new DOMException('The session changed.', 'AbortError');
  return checkCustomerMerge(primaryId, duplicateId);
}

// ─── AUTH ────────────────────────────────────────────────────────────────────

export const authApi = {
  login: async (email: string, password?: string) => {
    const res = await fetchApi<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return res;
  },
  activate: (token: string, code: string, password: string) =>
    fetchApi('/auth/activate', { method: 'POST', body: JSON.stringify({ token, code, password }) }),
  me: (options?: RequestInit) => fetchApi<any>('/auth/me', options),
  logout: () => fetchApi('/auth/logout', { method: 'POST' }),
};

// ─── CRM & LEADS (FLWUP_CRM) ─────────────────────────────────────────────────

export const leadApi = {
  getLeads: (params?: Record<string, string | number>, options?: RequestInit) => {
    const query = params
      ? '?' +
        Object.entries(params)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return fetchApi<Lead[]>(`/leads${query}`, options);
  },
  getLead: (id: string, options?: RequestInit) => fetchApi<Lead>(`/leads/${encodeURIComponent(id)}`, options),
  getRelated: (id: string, search = '') => fetchApi<{ duplicates: Lead[]; merged: Lead[] }>(`/leads/${encodeURIComponent(id)}/related?search=${encodeURIComponent(search)}`),
  merge: mergeCustomer,
  checkMerge: checkCustomerMerge,
  getAssignees: (id: string) => fetchApi<{ id: string; name: string; email: string }[]>(`/leads/${encodeURIComponent(id)}/assignees`),
  assign: (id: string, assigneeId: string | null, expectedOwnerId: string | null) =>
    fetchApi<Lead>(`/leads/${encodeURIComponent(id)}/assignment`, { method: 'PATCH', body: JSON.stringify({ assigneeId, expectedOwnerId }) }),
  createLead: (data: Partial<Lead>) =>
    fetchApi<Lead>('/prospects', { method: 'POST', body: JSON.stringify(data) }),
  updateLead: (id: string, data: Partial<Lead>) =>
    fetchApi<Lead>(`/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  addNote: (id: string, note: string, author?: string, requestId = crypto.randomUUID(), completeAction?: boolean) =>
    fetchApi<Lead>(`/leads/${encodeURIComponent(id)}/notes`, { method: 'POST', body: JSON.stringify({ note, requestId, ...(completeAction !== undefined ? { completeAction } : {}) }) }),
  getCrmStats: () => fetchApi<any>('/crm/stats'),
  getCrmRooftops: (rooftop?: string) => fetchApi<Rooftop[]>(`/crm/rooftops?rooftop=${encodeURIComponent(rooftop || 'All Locations')}`),
  getOrganization: () => fetchApi<any>('/crm/organization'),
  syncFlwup: (options?: { rooftop_id?: string; token?: string }) =>
    fetchApi<any>('/leads/sync-flwup', { method: 'POST', body: JSON.stringify(options || {}) }),
  getHistory: (id: string, includeBusiness = true, options?: RequestInit) =>
    fetchApi<CustomerHistoryData>(`/leads/${encodeURIComponent(id)}/history?includeBusiness=${includeBusiness}`, options),
  getBusiness: (id: string, options?: RequestInit) =>
    fetchApi<CustomerBusinessData>(`/leads/${encodeURIComponent(id)}/business`, options),
  searchBusinesses: (id: string, search = '', options?: RequestInit) =>
    fetchApi<BusinessSearchHit[]>(`/leads/${encodeURIComponent(id)}/business/search?search=${encodeURIComponent(search)}`, options),
  searchBusinessPeople: (id: string, search = '', options?: RequestInit) =>
    fetchApi<Lead[]>(`/leads/${encodeURIComponent(id)}/business/people-search?search=${encodeURIComponent(search)}`, options),
  attachBusiness: (id: string, payload: { businessId?: string; name?: string; abn?: string; industry?: string; phone?: string; email?: string; address?: string; notes?: string; role?: string; isPrimary?: boolean }) =>
    fetchApi<{ business: CustomerBusinessData; lead: Lead }>(`/leads/${encodeURIComponent(id)}/business/attach`, { method: 'POST', body: JSON.stringify(payload) }),
  updateBusinessLink: (id: string, businessId: string, payload: { role?: string; isPrimary?: boolean; name?: string; abn?: string; industry?: string; phone?: string; email?: string; address?: string; notes?: string }) =>
    fetchApi<{ business: CustomerBusinessData; lead: Lead }>(`/leads/${encodeURIComponent(id)}/business/${encodeURIComponent(businessId)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  detachBusiness: (id: string, businessId: string) =>
    fetchApi<{ business: CustomerBusinessData; lead: Lead }>(`/leads/${encodeURIComponent(id)}/business/${encodeURIComponent(businessId)}`, { method: 'DELETE' }),
  addPersonToBusiness: (id: string, businessId: string, payload: { existingLeadId?: string; name?: string; phone?: string; email?: string; role?: string; isPrimary?: boolean }) =>
    fetchApi<{ business: CustomerBusinessData; lead: Lead }>(`/leads/${encodeURIComponent(id)}/business/${encodeURIComponent(businessId)}/people`, { method: 'POST', body: JSON.stringify(payload) }),
};

export const customerMessageApi = {
  history: (id: string, page = 1, options?: RequestInit) => fetchApi<CustomerMessageHistory>(`/leads/${encodeURIComponent(id)}/messages?page=${page}`, options),
  media: (id: string, options?: RequestInit) => fetchApi<CustomerMedia[]>(`/leads/${encodeURIComponent(id)}/media?includeProcessing=true`, options),
  completeMedia: (id: string, mediaId: string) => fetchApi<CustomerMedia>(`/leads/${encodeURIComponent(id)}/media/${encodeURIComponent(mediaId)}/complete`, { method: 'POST', body: '{}' }),
  deleteMedia: (id: string, mediaId: string) => fetchApi<{ success: boolean; message?: string }>(`/leads/${encodeURIComponent(id)}/media/${encodeURIComponent(mediaId)}`, { method: 'DELETE' }),
  send: (id: string, data: { body: string; media_ids: string[]; request_id: string }) => fetchApi<CustomerMessage>(`/leads/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify(data) }),
  upload: async (id: string, file: File, recorded = false, onProgress?: (percent: number) => void, details?: RecordingDetails) => {
    const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
    const extMap: Record<string, string> = {
      jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
      heic: 'image/heic', heif: 'image/heif', dng: 'image/x-adobe-dng', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
      mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm',
      '3gp': 'video/3gpp', '3gpp': 'video/3gpp', '3g2': 'video/3gpp2', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
      mpg: 'video/mpeg', mpeg: 'video/mpeg', ts: 'video/mp2t', wmv: 'video/x-ms-wmv',
    };
    const resolvedType = (file.type && file.type !== 'application/octet-stream') ? file.type : (extMap[ext] || file.type || 'application/octet-stream');
    let upload = recorded ? recordingUploads.get(file)?.get(id) : undefined;
    if (upload?.generation !== sessionGeneration) upload = undefined;
    if (!upload) {
      const prepared = await fetchApi<{ id: string; upload: { chunk_size: number } }>(`/leads/${encodeURIComponent(id)}/media`, { method: 'POST', body: JSON.stringify({ name: file.name, content_type: resolvedType, size: file.size, ...(recorded ? { recorded, ...(details ? { duration_ms: details.durationMs } : {}) } : {}) }) });
      if (!prepared.data) throw new Error('Unable to prepare this upload.');
      upload = { id: prepared.data.id, chunkSize: prepared.data.upload.chunk_size, offset: 0, generation: sessionGeneration };
      if (recorded) {
        const uploads = recordingUploads.get(file) || new Map<string, RecordingUpload>();
        uploads.set(id, upload); recordingUploads.set(file, uploads);
      }
    }
    const chunkSize = upload.chunkSize;
    if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > 2 * 1024 * 1024) throw new Error('Invalid upload configuration.');
    for (let offset = upload.offset; offset < file.size; offset += chunkSize) {
      const chunk = file.slice(offset, Math.min(offset + chunkSize, file.size));
      for (let attempt = 0; ; attempt++) {
        try {
          await fetchApi<{ next_offset: number }>(`/leads/${encodeURIComponent(id)}/media/${encodeURIComponent(upload.id)}/content?offset=${offset}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: chunk, timeoutMs: 90000 });
          break;
        } catch (error) {
          const status = (error as Error & { status?: number }).status;
          if (attempt >= 2 || (status && status < 500 && status !== 429)) throw error;
        }
      }
      upload.offset = offset + chunk.size;
      onProgress?.(Math.round(upload.offset * 100 / file.size));
    }
    for(let attempt=0;;attempt++){
      try{const result = await customerMessageApi.completeMedia(id, upload.id); if (recorded) recordingUploads.get(file)?.delete(id); return result;}
      catch(error){const status=(error as Error & {status?:number}).status;if(attempt>=2||(status&&status<500&&status!==429))throw error;}
    }
  },
};

// ─── INVENTORY & CAPITAL TRACKER (BOORAN_INVENTORY_TRACKER) ──────────────────

export const inventoryApi = {
  getVehicles: (params?: Record<string, string | number>, options?: RequestInit) => {
    const query = params
      ? '?' +
        Object.entries(params)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return fetchApi<Vehicle[]>(`/inventory/vehicles${query}`, options);
  },
  getVehicle: (id: string) => fetchApi<Vehicle>(`/inventory/vehicles/${encodeURIComponent(id)}`),
  getVehicleProspects: (params: Record<string, string | number>, options?: RequestInit) => fetchApi<Lead[]>(`/inventory/vehicles/${encodeURIComponent(String(params.vehicleId))}/prospects?page=${params.page || 1}&limit=10`, options),
  softHold: (id: string, payload: { prospectName: string; notes?: string; consultant?: string }) =>
    fetchApi<any>(`/inventory/vehicles/${encodeURIComponent(id)}/soft-hold`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  releaseHold: (id: string, expected: { holdId?: string; heldAt?: string }) =>
    fetchApi<Vehicle>(`/inventory/vehicles/${encodeURIComponent(id)}/release-hold`, { method: 'POST', body: JSON.stringify(expected) }),
  getActionItems: (params?: Record<string, string | number>, options?: RequestInit) => {
    const query = params
      ? '?' +
        Object.entries(params)
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return fetchApi<ActionItem[]>(`/inventory/action-items${query}`, options);
  },
  updateActionItem: (id: string, data: { status: string; resolvedNotes?: string }) =>
    fetchApi<any>(`/inventory/action-items/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  getInventoryRooftops: (rooftop?: string) => fetchApi<Rooftop[]>(`/inventory/rooftops?rooftop=${encodeURIComponent(rooftop || 'All Locations')}`),
  getInventoryStats: () => fetchApi<any>('/inventory/stats'),
  getFeedLogs: (params?: Record<string, string | number>, options?: RequestInit) => fetchApi<FeedLog[]>(`/inventory/feed-logs?${new URLSearchParams(Object.entries(params || {}).map(([key, value]) => [key, String(value)]))}`, options),
  syncCsv: () => fetchApi<CsvSyncResult>('/inventory/sync-csv', { method: 'POST' }),
};

// ─── APPOINTMENTS ────────────────────────────────────────────────────────────

export const appointmentApi = {
  getAppointments: (params?: Record<string, string | number>, options?: RequestInit) => fetchApi<Appointment[]>(`/appointments?${new URLSearchParams(Object.entries(params || {}).map(([key, value]) => [key, String(value)]))}`, options),
  createAppointment: (data: Partial<Appointment>) =>
    fetchApi<Appointment>('/appointments', { method: 'POST', body: JSON.stringify(data) }),
  updateStatus: (id: string, status: 'Confirmed' | 'Completed' | 'No Show' | 'Cancelled') =>
    fetchApi<Appointment>(`/crm/appointments/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
};

// ─── STAFF ───────────────────────────────────────────────────────────────────

export const staffApi = {
  getStaff: (rooftop?: string, options?: RequestInit) => fetchApi<StaffMember[]>(`/staff?rooftop=${encodeURIComponent(rooftop || 'All Locations')}`, options),
};

export type StaffRole = Exclude<import('./auth').AuthUser['role'], 'super_admin'>;
export type StaffAccess = { role: StaffRole; site: string; allowedSites: string[]; viewCost: boolean };
export type StaffAccount = StaffAccess & { id: string; name: string; email: string; active: boolean; activationExpiresAt?: string };
export type StaffDirectory = { accounts: StaffAccount[]; sites: string[]; roles: StaffRole[] };
type StaffCredential = { password: string; setupCode?: never } | { setupCode: string; password?: never };
type StaffCreation = StaffAccount & { activationToken?: string };

export const staffAdminApi = {
  list: (signal: AbortSignal) => fetchApi<StaffDirectory>('/admin/staff', { signal }),
  create: (data: StaffAccess & { name: string; email: string } & StaffCredential) =>
    fetchApi<StaffCreation>('/admin/staff', { method: 'POST', body: JSON.stringify(data) }),
  renewActivation: (id: string, setupCode: string) =>
    fetchApi<StaffCreation>(`/admin/staff/${encodeURIComponent(id)}/activation`, { method: 'POST', body: JSON.stringify({ setupCode }) }),
  update: (id: string, data: StaffAccess) =>
    fetchApi<StaffAccount>(`/admin/staff/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(data) }),
};

export type DepartmentDelivery = {
  id: string; dealership: string; stockNumber?: string; dealNumber?: string; status?: string; deliveryDate?: string;
  repairOrder?: string; customer?: string; financeApproval?: string; fleetCompany?: string; jobs?: string[];
};

export function getDepartmentDeliveries(params: Record<string, string | number>, options?: RequestInit) {
  const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
  return fetchApi<DepartmentDelivery[]>(`/department/deliveries?${query}`, options);
}

export interface TeamActivityMember {
  id: string;
  name: string;
  site: string;
  activeLeads: number;
  leadsUpdated: number;
  openTasks: number;
  tasksCompleted: number;
  appointments: number;
}

export interface SalesTask {
  carriedForward?: boolean;
  diaryDate?: string;
  overdue?: boolean;
  _id: string;
  title: string;
  notes?: string;
  lead_id: string;
  due_at: string;
}

export const salesWorkApi = {
  team: (rooftop: string, signal: AbortSignal) =>
    fetchApi<TeamActivityMember[]>(`/team-activity?rooftop=${encodeURIComponent(rooftop)}`, { signal }),
  tasks: (params: Record<string, string | number>, options?: RequestInit) =>
    fetchApi<SalesTask[]>(`/sales-tasks?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`, options),
  createTask: (id: string, data: { title: string; dueAt: string; assigneeId: string }) =>
    fetchApi<SalesTask>(`/leads/${encodeURIComponent(id)}/tasks`, { method: 'POST', body: JSON.stringify(data) }),
  completeTask: (id: string) =>
    fetchApi<SalesTask>(`/sales-tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) }),
};

// ─── UNIFIED DASHBOARD & SEARCH ──────────────────────────────────────────────

export const unifiedApi = {
  getSummary: (rooftop?: string, options?: RequestInit) => fetchApi<UnifiedSummary>(`/unified/summary?rooftop=${encodeURIComponent(rooftop || 'All Locations')}`, options),
  search: (query: string, rooftop?: string, options?: RequestInit) =>
    fetchApi<{ leads: Lead[]; vehicles: Vehicle[]; actionItems: ActionItem[] }>(
      `/unified/search?q=${encodeURIComponent(query)}&rooftop=${encodeURIComponent(rooftop || 'All Locations')}`, options
    ),
};
