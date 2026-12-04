'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRefreshOnResume } from './use-refresh-on-resume';

type Response<T> = { success: boolean; data?: T; error?: string };

export function useShowroomQuery<T>(key: string | null, load: (signal: AbortSignal) => Promise<Response<T>>) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: boolean }>();
  const request = useRef<((afterChange?: boolean) => void) | undefined>(undefined);
  const refresh = useCallback(() => request.current?.(true), []);
  const resume = useCallback(() => request.current?.(), []);
  useRefreshOnResume(resume);

  useEffect(() => {
    if (key === null) return;
    const scope = key;
    let running: AbortController | undefined;
    let refreshAfter = false;
    async function fetchLatest(afterChange = false) {
      if (running) {
        refreshAfter ||= afterChange;
        return;
      }
      const controller = new AbortController();
      running = controller;
      try {
        const response = await load(controller.signal);
        if (controller.signal.aborted) return;
        if (!response.success) throw new Error(response.error);
        setResult({ key: scope, data: response.data });
      } catch {
        if (!controller.signal.aborted) setResult(previous => ({ key: scope, data: previous?.key === scope ? previous.data : undefined, error: true }));
      } finally {
        running = undefined;
        if (refreshAfter && !controller.signal.aborted) {
          refreshAfter = false;
          void fetchLatest();
        }
      }
    }
    request.current = fetchLatest;
    void fetchLatest();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void fetchLatest(); }, 20000);
    window.addEventListener('booran:data-changed', refresh);
    return () => {
      request.current = undefined;
      running?.abort();
      clearInterval(timer);
      window.removeEventListener('booran:data-changed', refresh);
    };
  }, [key, load, refresh]);

  const update = (apply: (data: T | undefined) => T) => {
    if (key === null) return;
    setResult(previous => ({ key, data: apply(previous?.key === key ? previous.data : undefined), error: previous?.key === key && previous.error }));
  };
  return { data: result?.key === key ? result.data : undefined, isLoading: key !== null && result?.key !== key, error: result?.key === key && result.error, refresh, update };
}
