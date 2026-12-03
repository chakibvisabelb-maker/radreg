import { useCallback, useEffect, useState } from "react";
import { dateLocale } from "./i18n";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: options.method ?? (options.body ? "POST" : "GET"),
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "/auth/login" && path !== "/auth/me") window.dispatchEvent(new Event("radreg:signed-out"));
    // No JSON error body on a 5xx means the dev proxy could not reach the API at all.
    const fallback =
      res.status >= 500 ? "Cannot reach the RadReg server. Check that the API is running (npm run dev)." : `Request failed (${res.status}).`;
    throw new ApiError(res.status, data.error ?? fallback);
  }
  return data as T;
}

/** Loads a resource and exposes reload(); errors are kept for display instead of thrown. */
export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load };
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

export function fmtDate(v: string | null | undefined) {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return d.toLocaleDateString(dateLocale(), { year: "numeric", month: "short", day: "2-digit" });
}

export function fmtDateTime(v: string | null | undefined) {
  if (!v) return "—";
  return new Date(v).toLocaleString(dateLocale(), { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Activity shown in the most readable unit, from a TBq value. */
export function fmtActivity(tbq: number | null | undefined) {
  if (tbq == null) return "—";
  const units: [number, string][] = [[1, "TBq"], [1e-3, "GBq"], [1e-6, "MBq"], [1e-9, "kBq"]];
  for (const [factor, unit] of units) {
    if (tbq >= factor) return `${(tbq / factor).toPrecision(3).replace(/\.?0+$/, "")} ${unit}`;
  }
  return `${(tbq / 1e-12).toPrecision(3)} Bq`;
}
