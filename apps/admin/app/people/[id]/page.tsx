'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import type { PaidPlan, PersonDetail } from '@app/shared';
import { PAID_PLANS, PROMPTS } from '@app/shared';
import { day, inr, itemName, nameOf, planName, useDecide, useLoad, when, words } from '../../lib';
import { KycChip, PlanChip, ReportTable, Thumbs } from '../../parts';
import { isAdmin, useAdmin } from '../../shell';
import { History } from '../history';

/** Give a plan for some days (goodwill, a payment that did not go through) or end it now. Nothing is charged. */
function PlanChange({ id, account, active, decide }: { id: string; account: NonNullable<PersonDetail['account']>; active: boolean; decide: ReturnType<typeof useDecide> }) {
  const [plan, setPlan] = useState<PaidPlan>(account.planActive && account.plan !== 'FREE' ? account.plan : 'STANDARD');
  const [days, setDays] = useState(30), [note, setNote] = useState('');
  const extends_ = account.planActive && account.plan === plan;
  if (!active) return null;
  const done = (ok: boolean) => { if (ok) setNote(''); };
  return (
    <div className="card">
      <h3>Change plan</h3>
      <div className="split">
        <label>Plan<select value={plan} onChange={(e) => setPlan(e.target.value as PaidPlan)}>{PAID_PLANS.map((p) => <option key={p} value={p}>{planName(p)}</option>)}</select></label>
        <label>Days<input type="number" min={1} max={366} value={days} onChange={(e) => setDays(Number(e.target.value))} /></label>
      </div>
      <label>Reason, for the audit log<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Paid but the plan did not start" /></label>
      {decide.error && <p role="alert" className="error">{decide.error}</p>}
      <div className="row">
        <button className="primary" disabled={decide.busy || !note.trim() || !(days >= 1 && days <= 366)}
          onClick={() => void decide.decide(`people/${id}/plan`, { action: 'GIVE', plan, days, note }).then(done)}>
          {extends_ ? `Add ${days} days to ${planName(plan)}` : `Give ${planName(plan)} for ${days} days`}</button>
        {account.planActive && <button className="danger" disabled={decide.busy || !note.trim()}
          onClick={() => window.confirm('End their plan now? They drop to Free straight away and nothing is refunded here.') && void decide.decide(`people/${id}/plan`, { action: 'END', note }).then(done)}>End plan now</button>}
      </div>
      <p className="soft small">Nothing is charged or refunded here; refunds are made in Razorpay.</p>
    </div>
  );
}

export default function Person() {
  const { id } = useParams<{ id: string }>(), me = useAdmin(), { data: p, error, load } = useLoad<PersonDetail>(`people/${id}`), d = useDecide(load), planD = useDecide(load);
  const [note, setNote] = useState('');
  if (!p) return error ? <p role="alert" className="error">{error}</p> : null;
  const banned = p.status === 'BANNED', can = p.status === 'ACTIVE' || (banned && isAdmin(me));
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div><h1 style={{ margin: 0 }}>{p.name ?? 'Deleted account'}{p.age ? `, ${p.age}` : ''}</h1>
        <p className="soft">{words(p.status)}{p.verified && ' · Verified'}{p.phoneHint && ` · Phone ${p.phoneHint}`} · Joined {when(p.createdAt)}</p></div>
      <Thumbs photos={p.photos} />
      {p.account && <div className="wide-left">
        <div className="card">
          <h3>Account</h3>
          <dl className="facts">
            <dt>Plan</dt><dd><PlanChip plan={p.account.plan} active={p.account.planActive} until={p.account.planExpiresAt} />{p.account.planActive && <span className="soft"> {p.account.planExpiresAt ? `until ${day(p.account.planExpiresAt)}` : 'with no end date'}</span>}</dd>
            <dt>KYC</dt><dd><KycChip kyc={p.account.kyc} />{p.account.kyc === 'NONE' && <span className="soft">Not started</span>}</dd>
            <dt>Calls</dt><dd>{p.account.takingCalls ? 'Taking calls' : 'Not taking calls'}</dd>
            <dt>Sparks</dt><dd>{p.account.sparks.toLocaleString('en-IN')}</dd>
            <dt>Earnings held</dt><dd>{inr(p.account.earningsPaise)}</dd>
            <dt>Spent in all</dt><dd>{inr(p.account.spentPaise)}</dd>
          </dl>
          {p.account.orders.length > 0 && <table><thead><tr><th>Recent payments</th><th className="num">Amount</th><th>Status</th></tr></thead>
            <tbody>{p.account.orders.map((o) => <tr key={o.id}><td>{itemName(o.sku)}<br /><span className="soft small">{when(o.paidAt ?? o.createdAt)}</span></td><td className="num">{inr(o.amountPaise)}</td><td>{words(o.status === 'CREATED' ? 'NOT_FINISHED' : o.status)}</td></tr>)}</tbody></table>}
        </div>
        <PlanChange id={id} account={p.account} active={p.status === 'ACTIVE'} decide={planD} />
      </div>}
      {(p.bio || p.prompts.length > 0) && <div className="card">{p.bio && <p>{p.bio}</p>}{p.prompts.map((x) => <p key={x.id}><span className="soft">{nameOf(PROMPTS, x.promptId)}</span><br />{x.answer}</p>)}</div>}
      {can && <div className="card" style={{ maxWidth: 520 }}>
        <label>{banned ? 'Why is the ban being lifted?' : 'Why are you banning this person?'}<textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {d.error && <p role="alert" className="error">{d.error}</p>}
        <button className={banned ? 'primary' : 'danger'} disabled={d.busy || !note.trim()} onClick={() => void d.decide(`people/${id}/ban`, { banned: !banned, note }).then((ok) => ok && setNote(''))}>{banned ? 'Lift ban' : 'Ban this person'}</button>
        {banned && <p className="soft">Their earlier matches and chats stay closed.</p>}
      </div>}
      <section className="stack"><h2>Reports about them</h2>{p.reports.length ? <ReportTable rows={p.reports} /> : <p className="soft">None.</p>}</section>
      <section className="stack"><h2>Decisions</h2><History rows={p.history} /></section>
    </div>
  );
}
