import Constants from 'expo-constants';
import type { Tokens } from '@app/shared';
import { storage } from './storage';

/** In development the API runs on the same machine as the Expo dev server, so reuse its address. */
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? `http://${devHost}:4000`;
export const mediaUrl = (path: string) => API_URL + path;
/** Rupees from paise: ₹1,234 or ₹1.14. */
export const inr = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

let tokens: Tokens | null = null;
let onSignedOut: () => void = () => {};
let refreshing: Promise<boolean> | null = null;

async function raw(path: string, init: RequestInit, token?: string): Promise<Response> {
  try {
    return await fetch(`${API_URL}/api/v1${path}`, {
      ...init, headers: { ...(init.headers as Record<string, string>), ...(token && { Authorization: `Bearer ${token}` }) },
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'Offline');
  }
}
async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : undefined; } catch { throw new ApiError(res.status, 'BAD_RESPONSE', 'Unexpected server response'); }
  if (res.ok) return body as T;
  const e = body as { code?: string; message?: string } | undefined;
  throw new ApiError(res.status, e?.code ?? 'HTTP_ERROR', e?.message ?? 'Something went wrong');
}
async function setTokens(t: Tokens | null) {
  tokens = t;
  await (t ? storage.set('tokens', JSON.stringify(t)) : storage.remove('tokens'));
}

/** One refresh at a time: the server treats a reused refresh token as stolen and ends the session. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    if (!tokens) return false;
    const res = await raw('/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
    if (res.status === 401) { await setTokens(null); onSignedOut(); return false; }
    await setTokens(await parse<Tokens>(res));
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: object): Promise<T> {
  const form = body instanceof FormData;
  const init: RequestInit = { method, ...(body && { body: form ? body : JSON.stringify(body), headers: form ? {} : { 'Content-Type': 'application/json' } }) };
  const used = tokens?.accessToken;
  let res = await raw(path, init, used);
  if (res.status === 401 && used) {
    // Another request may already have refreshed while this one was in flight.
    if (tokens?.accessToken !== used || (await refreshSession())) res = await raw(path, init, tokens?.accessToken);
  }
  return parse<T>(res);
}

export const session = {
  async restore() {
    const saved = await storage.get('tokens');
    try { tokens = saved ? (JSON.parse(saved) as Tokens) : null; } catch { tokens = null; }
    return !!tokens;
  },
  start: (t: Tokens) => setTokens(t),
  end: () => setTokens(null),
  accessToken: () => tokens?.accessToken ?? '',
  onSignedOut: (fn: () => void) => { onSignedOut = fn; },
};
