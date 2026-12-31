'use client';
import { useCallback, useEffect, useState } from 'react';
import type { AdminRole, Sku } from '@app/shared';
import { PLANS, SKUS, TERMS } from '@app/shared';

export class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export async function api<T = void>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, body?: object): Promise<T> {
  const res = await fetch(`/api/v1/admin/${path}`, { method, ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) })
    .catch(() => { throw new ApiError(0, "Can't reach the server"); });
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { throw new ApiError(res.status, 'The API is not responding'); }
  if (res.ok) return data as T;
  if (res.status === 401 && path !== 'login' && path !== 'me') window.dispatchEvent(new Event('signed-out'));
  throw new ApiError(res.status, (data as { message?: string } | undefined)?.message ?? 'Something went wrong');
}

/** After any decision, the sidebar counts refresh. */
export const decided = () => window.dispatchEvent(new Event('decided'));

export function useLoad<T>(path: string) {
  const [data, setData] = useState<T>(), [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setData(await api<T>('GET', path)); setError(''); } catch (e) { setError((e as Error).message); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}

/** Runs a decision, then reloads. A 409 means a colleague got there first, so reload then too. */
export function useDecide(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const decide = async (path: string, body: object) => {
    setBusy(true); setError('');
    try { await api('POST', path, body); return true; } catch (e) { setError((e as Error).message); return false; } finally { await reload(); decided(); setBusy(false); }
  };
  return { busy, error, decide };
}
export const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const nameOf = (list: readonly { id: string; en: string }[], id: string) => list.find((x) => x.id === id)?.en ?? id;
export const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const words = (s: string) => s[0] + s.slice(1).toLowerCase().replaceAll('_', ' ');
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium' });
export const roleName = (r: AdminRole) => ({ OWNER: 'Owner', ADMIN: 'Administrator', MODERATOR: 'Moderator' })[r];
export const planName = (p: keyof typeof PLANS) => PLANS[p].name;
/** What an order bought, in words: "Premium, 1 month" or "140 Sparks". */
export function itemName(sku: string) {
  const s = SKUS[sku as Sku];
  if (!s) return sku;
  if (s.kind === 'PLAN') return `${PLANS[s.plan].name}, ${TERMS[s.term].en}`;
  return `${s.count} ${s.kind === 'SPARKS' ? 'Sparks' : s.kind === 'BOOST' ? 'boosts' : s.count === 1 ? 'bouquet' : 'bouquets'}`;
}
export const mins = (m: number) => `${Math.round(m).toLocaleString('en-IN')} min`;

/** A list that loads 50 at a time; `more` adds the next page. Changing the path starts again. */
export function usePaged<T, P extends { next: string | null }>(path: string, rowsOf: (p: P) => T[]) {
  const [page, setPage] = useState<P>(), [rows, setRows] = useState<T[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const get = useCallback(async (cursor?: string) => {
    setBusy(true);
    try {
      const p = await api<P>('GET', `${path}${path.includes('?') ? '&' : '?'}${cursor ? `cursor=${cursor}` : ''}`);
      setPage(p); setRows((r) => (cursor ? [...r, ...rowsOf(p)] : rowsOf(p))); setError('');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  // rowsOf is a plain picker; only a new path means a new list.
  }, [path]);
  useEffect(() => { void get(); }, [get]);
  return { page, rows, error, busy, more: page?.next ? () => void get(page.next!) : undefined, reload: () => get() };
}

/** Read a query parameter. Pages render only in the browser (after sign-in), so window is there. */
export const param = (name: string) => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name));
/** Keep the filters in the address, so a filtered list can be bookmarked or shared with the team. */
export function setParams(values: Record<string, string | undefined>) {
  const q = new URLSearchParams(window.location.search);
  for (const [k, v] of Object.entries(values)) if (v) q.set(k, v); else q.delete(k);
  const s = q.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
}
export const query = (values: Record<string, string | undefined>) =>
  Object.entries(values).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
