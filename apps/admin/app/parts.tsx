'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { AdminUserRow, PersonSummary, ReportSummary } from '@app/shared';
import { PHOTO_REJECT_REASONS, REPORT_REASONS } from '@app/shared';
import { day, inr, nameOf, planName, when, words } from './lib';

export function PersonLine({ p }: { p: PersonSummary }) {
  return <p><Link href={`/people/${p.userId}`}>{p.name ?? 'No name'}{p.age ? `, ${p.age}` : ''}</Link>{p.verified && <span className="good"> · Verified</span>}</p>;
}
export function Thumbs({ photos, skip }: { photos: PersonSummary['photos']; skip?: string }) {
  const list = photos.filter((p) => p.id !== skip);
  if (!list.length) return null;
  return <div className="thumbs">{list.map((p) => (
    <figure key={p.id} style={{ margin: 0 }}><a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Profile photo, ${p.status.toLowerCase()}`} /></a>
      <figcaption className="soft" style={{ fontSize: 12, maxWidth: 72 }}>{p.rejectReason ? nameOf(PHOTO_REJECT_REASONS, p.rejectReason) : words(p.status)}</figcaption></figure>
  ))}</div>;
}
/** Approve in one click; rejecting needs a reason, because the person is shown it. */
export function Verdict({ reasons, busy, onDecide, approveText = 'Approve' }: {
  reasons: readonly { id: string; en: string }[]; busy: boolean; onDecide: (body: object) => void; approveText?: string;
}) {
  const [reason, setReason] = useState('');
  return (
    <div className="stack">
      <button className="primary" disabled={busy} onClick={() => onDecide({ approve: true })}>{approveText}</button>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select aria-label="Reason for rejecting" value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Reason to reject</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.en}</option>)}
        </select>
        <button className="danger" disabled={busy || !reason} onClick={() => onDecide({ approve: false, reason })}>Reject</button>
      </div>
    </div>
  );
}
export function ReportTable({ rows }: { rows: ReportSummary[] }) {
  return (
    <table><thead><tr><th>Reason</th><th>Person</th><th>Open against them</th><th>Received</th><th>Status</th></tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.id}><td><Link href={`/reports/${r.id}`} className={r.reason === 'UNDERAGE' ? 'error' : undefined}>{nameOf(REPORT_REASONS, r.reason)}</Link></td>
          <td>{r.reportedName ?? 'Deleted account'}</td><td>{r.openAgainst}</td><td>{when(r.createdAt)}</td><td>{words(r.status)}</td></tr>
      ))}</tbody></table>
  );
}

/** Photo and name, linking to the person. */
export function Who({ userId, name, photo, sub }: { userId: string; name: string | null; photo?: string | null; sub?: string }) {
  return (
    <div className="who">
      {photo ? <img src={photo} alt="" /> : <span className="ph" aria-hidden>{(name ?? '?')[0]}</span>}
      <span><Link href={`/people/${userId}`}>{name ?? 'No name'}</Link>{sub && <><br /><span className="soft small">{sub}</span></>}</span>
    </div>
  );
}
export function PlanChip({ plan, active, until }: { plan: AdminUserRow['plan']; active: boolean; until: string | null }) {
  if (plan === 'FREE' || !active) return <span className="chip">Free</span>;
  return <span className="chip paid" title={until ? `Ends ${day(until)}` : 'No end date'}>{planName(plan)}</span>;
}
export function KycChip({ kyc }: { kyc: AdminUserRow['kyc'] }) {
  if (kyc === 'APPROVED') return <span className="chip good">KYC done</span>;
  if (kyc === 'PENDING') return <span className="chip warn">KYC waiting</span>;
  if (kyc === 'REJECTED') return <span className="chip bad">KYC turned down</span>;
  return null;
}
/** A row of pill buttons; the chosen one is pressed. */
export function Filters<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return <div className="filters" role="group" aria-label={label}>{options.map(([v, text]) => <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}</div>;
}
export function UserTable({ rows, ends }: { rows: AdminUserRow[]; ends?: boolean }) {
  return (
    <div className="table"><table>
      <thead><tr><th>Person</th><th>Plan</th>{ends && <th>Ends</th>}<th>Checks</th><th className="num">Sparks</th><th className="num">Earned</th><th className="num">Spent</th><th>Joined</th><th>Last seen</th></tr></thead>
      <tbody>{rows.map((u) => (
        <tr key={u.userId}>
          <td><Who userId={u.userId} name={u.name} photo={u.photo} sub={[u.age, u.gender && words(u.gender), u.phoneHint].filter(Boolean).join(', ')} /></td>
          <td><PlanChip plan={u.plan} active={u.planActive} until={u.planExpiresAt} /></td>
          {ends && <td>{u.planExpiresAt ? day(u.planExpiresAt) : <span className="soft">No end date</span>}</td>}
          <td><div className="row" style={{ gap: 4 }}>
            {u.status === 'BANNED' && <span className="chip bad">Banned</span>}{u.status === 'DELETED' && <span className="chip">Deleted</span>}
            {u.verified && <span className="chip good">Verified</span>}<KycChip kyc={u.kyc} />{u.takingCalls && <span className="chip">Takes calls</span>}
          </div></td>
          <td className="num">{u.sparks.toLocaleString('en-IN')}</td><td className="num">{u.earningsPaise ? inr(u.earningsPaise) : '–'}</td>
          <td className="num">{u.spentPaise ? inr(u.spentPaise) : '–'}</td><td>{day(u.joinedAt)}</td><td>{day(u.lastActiveAt)}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
export function More({ more, busy, shown, total }: { more?: () => void; busy: boolean; shown: number; total?: number }) {
  return (
    <div className="row" style={{ marginTop: 12 }}>
      {total !== undefined && <span className="soft">Showing {shown.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}</span>}
      {more && <button disabled={busy} onClick={more}>Show more</button>}
    </div>
  );
}
