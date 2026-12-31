'use client';
import { FormEvent, useState } from 'react';
import type { AdminRole, StaffMember, StaffSecret } from '@app/shared';
import { api, roleName, useLoad, when } from '../lib';
import { useAdmin } from '../shell';

const ROLES: [AdminRole, string][] = [
  ['MODERATOR', 'Reviews reports, photos and selfies. Sees no money or phone numbers.'],
  ['ADMIN', 'Everything a moderator does, plus users, money, KYC, payouts and the audit log.'],
  ['OWNER', 'Everything, and manages the team.'],
];

/** Shown once after adding someone or resetting their sign-in. */
function Secret({ s, onDone }: { s: StaffSecret; onDone: () => void }) {
  const [copied, setCopied] = useState('');
  const copy = (what: string, text: string) => void navigator.clipboard?.writeText(text).then(() => setCopied(what)).catch(() => {});
  return (
    <section className="card secret" aria-labelledby="secret-title" style={{ maxWidth: 640 }}>
      <h2 id="secret-title">Sign-in for {s.member.name}</h2>
      <p>Send this to them privately. It is shown only now: if it is lost, reset their sign-in.</p>
      <dl className="facts">
        <dt>Email</dt><dd><code>{s.member.email}</code></dd>
        <dt>Password</dt><dd><code>{s.password}</code> <button className="quiet" onClick={() => copy('password', s.password)}>{copied === 'password' ? 'Copied' : 'Copy'}</button></dd>
        <dt>Authenticator key</dt><dd><code>{s.authenticatorKey}</code> <button className="quiet" onClick={() => copy('key', s.authenticatorKey)}>{copied === 'key' ? 'Copied' : 'Copy'}</button></dd>
      </dl>
      <p className="small">They add the key to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) as a time-based 6-digit code, or open this link on their phone: <a href={s.otpauthUrl}>add to authenticator</a>.</p>
      <div><button className="primary" onClick={onDone}>I&apos;ve sent it</button></div>
    </section>
  );
}

export default function Team() {
  const me = useAdmin(), { data: team, error, load } = useLoad<StaffMember[]>('team');
  const [secret, setSecret] = useState<StaffSecret>(), [busy, setBusy] = useState(false), [fail, setFail] = useState('');
  if (me.role !== 'OWNER') return <><h1>Team</h1><p className="soft">Only an owner can manage the team.</p></>;

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setFail('');
    try { await f(); } catch (e) { setFail((e as Error).message); } finally { await load(); setBusy(false); }
  };
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget, body = Object.fromEntries(new FormData(form));
    void run(async () => { setSecret(await api<StaffSecret>('POST', 'team', body)); form.reset(); });
  };
  const change = (m: StaffMember, body: { role?: AdminRole; disabled?: boolean }) => run(() => api('PATCH', `team/${m.id}`, body));
  const reset = (m: StaffMember) => {
    if (!window.confirm(`Reset ${m.name}'s sign-in? Their password and authenticator stop working and they are signed out.`)) return;
    void run(async () => setSecret(await api<StaffSecret>('POST', `team/${m.id}/reset`)));
  };

  return (
    <>
      <div className="head"><div><h1>Team</h1><p className="soft">Who can sign in to this dashboard. Every change is written to the audit log.</p></div></div>
      {secret && <div style={{ marginBottom: 24 }}><Secret s={secret} onDone={() => setSecret(undefined)} /></div>}
      {(error || fail) && <p role="alert" className="error" style={{ marginBottom: 12 }}>{error || fail}</p>}
      {team && <div className="table"><table>
        <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th>Access</th><th /></tr></thead>
        <tbody>{team.map((m) => {
          const self = m.id === me.id;
          return (
            <tr key={m.id}>
              <td><strong>{m.name}</strong>{self && <span className="soft"> (you)</span>}<br /><span className="soft small">{m.email}</span></td>
              <td>{self ? roleName(m.role) : (
                <select aria-label={`Role for ${m.name}`} style={{ width: 'auto' }} value={m.role} disabled={busy}
                  onChange={(e) => void change(m, { role: e.target.value as AdminRole })}>
                  {ROLES.map(([r]) => <option key={r} value={r}>{roleName(r)}</option>)}
                </select>)}</td>
              <td>{m.lastLoginAt ? when(m.lastLoginAt) : <span className="soft">Never</span>}</td>
              <td>{m.disabled ? <span className="chip bad">Turned off</span> : <span className="chip good">Can sign in</span>}</td>
              <td><div className="row" style={{ justifyContent: 'flex-end' }}>{!self && <>
                <button disabled={busy} onClick={() => reset(m)}>Reset sign-in</button>
                {m.disabled
                  ? <button disabled={busy} onClick={() => void change(m, { disabled: false })}>Turn on</button>
                  : <button className="danger" disabled={busy} onClick={() => void change(m, { disabled: true })}>Turn off</button>}
              </>}</div></td>
            </tr>
          );
        })}</tbody>
      </table></div>}
      <p className="soft small" style={{ marginTop: 8 }}>You can&apos;t change your own account; ask another owner. There is always at least one owner.</p>

      <section className="section" style={{ maxWidth: 640 }}>
        <h2>Add someone</h2>
        <form className="card" onSubmit={add}>
          <div className="split">
            <label>Name<input name="name" required maxLength={80} autoComplete="off" /></label>
            <label>Work email<input name="email" type="email" required maxLength={200} autoComplete="off" /></label>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            <legend style={{ fontWeight: 600, marginBottom: 4 }}>Role</legend>
            {ROLES.map(([r, about], i) => (
              <label key={r} className="row" style={{ fontWeight: 400, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <input type="radio" name="role" value={r} defaultChecked={i === 0} style={{ width: 18, minHeight: 18, marginTop: 3 }} />
                <span><strong>{roleName(r)}</strong><br /><span className="soft small">{about}</span></span>
              </label>
            ))}
          </fieldset>
          <div><button className="primary" disabled={busy}>Add and make sign-in</button></div>
        </form>
      </section>
    </>
  );
}
