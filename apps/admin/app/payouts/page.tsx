'use client';
import { useState } from 'react';
import type { AdminPayout, AdminPayouts } from '@app/shared';
import { PersonLine } from '../parts';
import { inr, useDecide, useLoad, when } from '../lib';

type Tab = 'REQUESTED' | 'SENDING' | 'DONE';
const TABS: [Tab, string][] = [['REQUESTED', 'To review'], ['SENDING', 'Sending'], ['DONE', 'Done']];

/** With RazorpayX, approving sends it. Without (or if you paid another way), record the UPI reference. */
function Request({ p, razorpayx, busy, onDecide }: { p: AdminPayout; razorpayx: boolean; busy: boolean; onDecide: (body: object) => void }) {
  const [ref, setRef] = useState(''), [reason, setReason] = useState('');
  const byHand = (
    <>
      <label>UPI reference (UTR) after you send it<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="12-digit UTR" /></label>
      <button className={razorpayx ? undefined : 'primary'} disabled={busy || ref.trim().length < 3} onClick={() => onDecide({ action: 'PAID', reference: ref.trim() })}>Mark paid</button>
    </>
  );
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between' }}><strong style={{ fontSize: 22 }}>{inr(p.netPaise)}</strong><span className="soft">Asked {when(p.createdAt)}</span></div>
      {!!p.tdsPaise && <p className="soft">{inr(p.amountPaise)} earned, less {inr(p.tdsPaise)} TDS kept back for the government. Send {inr(p.netPaise)}.</p>}
      <PersonLine p={p.person} />
      <p>UPI ID <code>{p.upiId}</code> <button onClick={() => void navigator.clipboard.writeText(p.upiId)}>Copy</button></p>
      {razorpayx ? <>
        <button className="primary" disabled={busy} onClick={() => onDecide({ action: 'SEND' })}>Send {inr(p.netPaise)} with RazorpayX</button>
        <details><summary className="soft">Paid another way</summary><div className="stack" style={{ marginTop: 8 }}>{byHand}</div></details>
      </> : byHand}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input aria-label="Reason for rejecting, shown to them" placeholder="Reason, shown to them" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="danger" disabled={busy || reason.trim().length < 3} onClick={() => onDecide({ action: 'REJECT', reference: reason.trim() })}>Reject</button>
      </div>
    </div>
  );
}

const result = (p: AdminPayout) => p.status === 'PAID' ? `Paid, ${p.reference}` : p.status === 'FAILED' ? `Failed: ${p.reference}. Back in their earnings.` : `Rejected: ${p.reference}`;

export default function Payouts() {
  const [tab, setTab] = useState<Tab>('REQUESTED');
  const { data, error, load } = useLoad<AdminPayouts>(`payouts?status=${tab}`);
  const { busy, error: failed, decide } = useDecide(load);
  const rows = data?.payouts;
  return (
    <>
      <h1>Payouts</h1>
      <p className="soft" style={{ marginBottom: 16 }}>
        People who take calls earn 20% of what callers pay. {data?.razorpayx
          ? `RazorpayX sends payouts by UPI. ${data.autoMaxInr
            ? `A person's first payout waits here for you, and so does anything over ${inr(data.autoMaxInr * 100)} for one person in a day; the rest go out by themselves.`
            : 'Automatic payouts are off, so every request waits here for you.'} Failed or reversed payouts go back to their earnings.`
          : 'RazorpayX is not set up, so send each request by UPI from the business account and mark it paid with the reference. Rejecting gives the money back to their earnings.'}
      </p>
      <div className="row" role="tablist" style={{ marginBottom: 16 }}>
        {TABS.map(([s, text]) => <button key={s} role="tab" aria-selected={tab === s} className={tab === s ? 'primary' : undefined} onClick={() => setTab(s)}>{text}</button>)}
      </div>
      {(error || failed) && <p role="alert" className="error">{error || failed}</p>}
      {rows && !rows.length && <p className="soft">{tab === 'REQUESTED' ? 'Nothing to review.' : tab === 'SENDING' ? 'Nothing on its way.' : 'No payouts yet.'}</p>}
      {rows && tab === 'REQUESTED' && <div className="grid">{rows.map((p) => <Request key={p.id} p={p} razorpayx={!!data?.razorpayx} busy={busy} onDecide={(b) => void decide(`payouts/${p.id}`, b)} />)}</div>}
      {rows && tab !== 'REQUESTED' && !!rows.length && (
        <table><thead><tr><th>Person</th><th className="num">Sent</th><th className="num">TDS</th><th>UPI ID</th><th>{tab === 'SENDING' ? 'RazorpayX' : 'Result'}</th><th>By</th><th>When</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}><td><PersonLine p={p.person} /></td><td className="num">{inr(p.netPaise)}</td><td className="num">{p.tdsPaise ? inr(p.tdsPaise) : ''}</td><td>{p.upiId}</td>
              <td className={p.status === 'PAID' ? 'good' : p.status === 'SENDING' ? undefined : 'error'}>{tab === 'SENDING' ? `${p.providerStatus ?? 'Not answered yet, retrying'}${p.providerPayoutId ? `, ${p.providerPayoutId}` : ''}` : result(p)}</td>
              <td>{p.adminName ?? (p.providerPayoutId ? 'Automatic' : '')}</td><td>{when(p.decidedAt ?? p.createdAt)}</td></tr>
          ))}</tbody></table>
      )}
    </>
  );
}
