'use client';
import { createContext, FormEvent, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { AdminCounts, AdminMe } from '@app/shared';
import { api, ApiError, roleName } from './lib';

const MeCtx = createContext<AdminMe | null>(null);
export const useAdmin = () => useContext(MeCtx)!;
/** Administrators and owners see money and personal details; moderators only review content. */
export const isAdmin = (me: AdminMe) => me.role !== 'MODERATOR';

function Login({ onDone }: { onDone: (m: AdminMe) => void }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError('');
    try { onDone(await api<AdminMe>('POST', 'login', Object.fromEntries(new FormData(e.currentTarget)))); }
    catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <div className="login"><form className="card" onSubmit={submit}>
      <div className="brand" style={{ padding: 0 }}><i aria-hidden>♥</i>Dating App admin</div>
      <label>Email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <label>Authenticator code<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" title="6 digits" required /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" disabled={busy}>Sign in</button>
      <p className="soft small">No account? An owner adds you from the Team page.</p>
    </form></div>
  );
}

type Item = { href: string; text: string; n?: number; show?: boolean };

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [me, setMe] = useState<AdminMe | null>(), [counts, setCounts] = useState<AdminCounts>(), [error, setError] = useState('');
  const check = useCallback(() => {
    setError('');
    api<AdminMe>('GET', 'me').then(setMe).catch((e: ApiError) => (e.status === 401 ? setMe(null) : setError(e.message)));
  }, []);
  useEffect(() => {
    check();
    const out = () => setMe(null);
    window.addEventListener('signed-out', out);
    return () => window.removeEventListener('signed-out', out);
  }, [check]);
  useEffect(() => {
    if (!me) return;
    const refresh = () => { api<AdminCounts>('GET', 'counts').then(setCounts).catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 30_000);
    window.addEventListener('decided', refresh);
    return () => { clearInterval(timer); window.removeEventListener('decided', refresh); };
  }, [me]);

  if (error) return <div className="login"><div className="stack"><p role="alert" className="error">{error}</p><button onClick={check}>Try again</button></div></div>;
  if (me === undefined) return null;
  if (!me) return <Login onDone={setMe} />;
  const admin = isAdmin(me), owner = me.role === 'OWNER';
  const groups: [string | null, Item[]][] = [
    [null, [{ href: '/', text: 'Overview' }]],
    ['People', [
      { href: '/users', text: 'Users', show: admin }, { href: '/people', text: 'Find by phone', show: admin },
      { href: '/reports', text: 'Reports', n: counts?.reports }, { href: '/photos', text: 'Photos', n: counts?.photos },
      { href: '/selfies', text: 'Selfies', n: counts?.verifications }, { href: '/kyc', text: 'KYC', n: counts?.kyc, show: admin },
    ]],
    ['Money', [
      { href: '/money', text: 'Revenue', show: admin }, { href: '/subscriptions', text: 'Subscriptions', show: admin },
      { href: '/payments', text: 'Payments', show: admin }, { href: '/calls', text: 'Calls', show: admin },
      { href: '/payouts', text: 'Payouts', n: counts?.payouts, show: admin }, { href: '/tds', text: 'TDS', show: admin },
    ]],
    ['System', [
      { href: '/team', text: 'Team', show: owner }, { href: '/settings', text: 'Settings', show: admin }, { href: '/audit', text: 'Audit log', show: admin },
    ]],
  ];
  // A person's page belongs under Users; "Find by phone" is only the search form.
  const current = (href: string) => (href === '/' || href === '/people' ? path === href : path === href || path.startsWith(`${href}/`) || (href === '/users' && path.startsWith('/people/')));
  return (
    <MeCtx.Provider value={me}><div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand"><i aria-hidden>♥</i>Dating App</div>
        {groups.map(([title, items]) => {
          const shown = items.filter((i) => i.show !== false);
          if (!shown.length) return null;
          return [
            title && <p key={title} className="group">{title}</p>,
            ...shown.map((i) => (
              <Link key={i.href} href={i.href} aria-current={current(i.href) ? 'page' : undefined}>
                <span>{i.text}</span>{!!i.n && <span className="n" aria-label={`${i.n} waiting`}>{i.n}</span>}
              </Link>
            )),
          ];
        })}
        <div className="foot"><span><strong>{me.name}</strong><span className="soft">{roleName(me.role)}</span></span>
          <button onClick={() => void api('POST', 'logout').catch(() => {}).then(() => setMe(null))}>Sign out</button></div>
      </nav>
      <main>{children}</main>
    </div></MeCtx.Provider>
  );
}
