'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchApi, getSessionGeneration } from './api';
import type { AuthUser } from './auth';
import type { CrmReport } from './crm-report';
import type { TrafficData } from './daily-traffic';
import type { DpReport } from './dp-dashboard';

type DashboardData = { today: TrafficData; dp: DpReport; pulse: CrmReport };
export type DashboardName = keyof DashboardData;
type Summary = DashboardData[DashboardName];
type Params = Record<string, string | number>;

const dashboards = {
  today: { endpoint: '/daily-traffic', interval: 5000 },
  dp: { endpoint: '/dp/dashboard', interval: 10000 },
  pulse: { endpoint: '/crm/report', interval: 10000 },
};
const maxAge = 60000;
const prefetchAge = 30000;
const summaries = new Map<string, Summary>();
type SummaryRequest = { promise: Promise<Summary>; controller: AbortController; readers: number };
const requests = new Map<string, SummaryRequest>();
let storedSession = -1;

export function dashboardViewer(user: AuthUser | null) {
  return user ? JSON.stringify([user.id, user.role, user.site, user.allowedSites, user.allocationOnly, user.viewCost]) : '';
}

function dashboardQuery(params: Params) {
  const query = new URLSearchParams(Object.entries(params).map(([name, value]) => [name, String(value)]));
  query.sort();
  return query.toString();
}

function keyFor(name: DashboardName, viewer: string, query: string) {
  return JSON.stringify([getSessionGeneration(), viewer, name, query]);
}

function startRequest(name: DashboardName, key: string, query: string, refresh: boolean, requestKey: string, session: number) {
  const controller = new AbortController();
  const { endpoint } = dashboards[name];
  const promise = fetchApi<Summary>(`${endpoint}?${query}&snapshot=${refresh ? 'refresh' : 'true'}`,
    { signal: controller.signal, timeoutMs: name === 'pulse' ? 45000 : 20000 }).then(result => {
    if (!result.data) throw new Error('The dashboard returned no report.');
    if (controller.signal.aborted || session !== getSessionGeneration()) throw new DOMException('The request expired.', 'AbortError');
    const previous = summaries.get(key);
    if (previous && Date.parse(previous.computedAt) > Date.parse(result.data.computedAt)) return previous;
    summaries.delete(key);
    if (summaries.size >= 18) summaries.delete(summaries.keys().next().value!);
    summaries.set(key, result.data);
    return result.data;
  }).catch((error: Error & { status?: number }) => {
    if (error.status === 401 || error.status === 403) summaries.delete(key);
    throw error;
  }).finally(() => { if (requests.get(requestKey) === request) requests.delete(requestKey); });
  const request = { promise, controller, readers: 0 };
  requests.set(requestKey, request);
  return request;
}

function requestSummary(name: DashboardName, key: string, query: string, refresh: boolean) {
  const session = getSessionGeneration();
  if (storedSession !== session) {
    summaries.clear();
    for (const request of requests.values()) request.controller.abort();
    requests.clear();
    storedSession = session;
  }

  const requestKey = JSON.stringify([key, refresh]);
  const request = requests.get(requestKey) ?? startRequest(name, key, query, refresh, requestKey, session);
  request.readers++;
  let released = false;
  return { promise: request.promise, release() {
    if (released) return;
    released = true;
    request.readers--;
    if (!request.readers && requests.get(requestKey) === request) {
      requests.delete(requestKey);
      request.controller.abort();
    }
  } };
}

function recentSummary(key: string, now: number) {
  const summary = summaries.get(key);
  return summary && now - Date.parse(summary.computedAt) < maxAge ? summary : undefined;
}

export async function prefetchDashboardSummary(name: DashboardName, viewer: string, params: Params) {
  if (!viewer) return;
  const query = dashboardQuery(params);
  const key = keyFor(name, viewer, query);
  const summary = summaries.get(key);
  if (summary && Date.now() - Date.parse(summary.computedAt) < prefetchAge) return;
  const request = requestSummary(name, key, query, false);
  await request.promise.finally(request.release);
}

type View = { key: string; data?: Summary; loading: boolean; error: string | null };

export function useDashboardSummary<Name extends DashboardName>(name: Name, viewer: string, params: Params) {
  const query = dashboardQuery(params);
  const key = viewer ? keyFor(name, viewer, query) : '';
  const [view, setView] = useState<View | null>(null);
  const refreshRef = useRef<() => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(), []);

  useEffect(() => {
    if (!key) return;
    let active = true;
    let pending: ReturnType<typeof requestSummary> | null = null;
    let refreshQueued = false;

    const check = async (fresh = false) => {
      if (pending) {
        if (fresh) refreshQueued = true;
        return;
      }
      const request = requestSummary(name, key, query, fresh);
      pending = request;
      setView(previous => ({ key, data: previous?.key === key ? previous.data : recentSummary(key, Date.now()),
        loading: true, error: previous?.key === key && !fresh ? previous.error : null }));
      try {
        const data = await request.promise;
        if (active) setView({ key, data, loading: false, error: null });
      } catch (error) {
        const failure = error as Error & { status?: number };
        if (active && failure.name !== 'AbortError') setView(previous => ({ key,
          data: previous?.key === key && failure.status !== 401 && failure.status !== 403 ? previous.data : undefined,
          loading: false, error: failure.message }));
      } finally {
        request.release();
        pending = null;
        if (active && refreshQueued) {
          refreshQueued = false;
          void check(true);
        }
      }
    };

    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    const changed = () => { void check(true); };
    refreshRef.current = changed;
    void check();
    const timer = window.setInterval(visible, dashboards[name].interval);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    window.addEventListener('booran:data-changed', changed);
    return () => {
      active = false;
      refreshRef.current = () => {};
      pending?.release();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
      window.removeEventListener('booran:data-changed', changed);
    };
  }, [key, name, query]);

  const current = view?.key === key ? view : null;
  const candidate = current?.data ?? (current ? undefined : recentSummary(key, Date.now()));
  const expiresAt = candidate ? Date.parse(candidate.computedAt) + maxAge : 0;
  const [, expire] = useState(0);
  useEffect(() => {
    if (expiresAt <= Date.now()) return;
    const timer = setTimeout(() => { expire(value => value + 1); }, expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [key, expiresAt]);
  const data = (expiresAt > Date.now() ? candidate : undefined) as DashboardData[Name] | undefined;
  return {
    data,
    revision: data ? Date.parse(data.computedAt) : 0,
    error: current?.error ?? null,
    loading: current?.loading ?? true,
    refresh,
  };
}
