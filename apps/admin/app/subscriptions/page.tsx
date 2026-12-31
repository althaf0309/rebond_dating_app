'use client';
import { useState } from 'react';
import type { AdminSubscriptions, PaidPlan } from '@app/shared';
import { PAID_PLANS } from '@app/shared';
import { inr, param, planName, query, setParams, useLoad } from '../lib';
import { Filters, UserTable } from '../parts';

type PlanFilter = PaidPlan | 'all';
const PLAN_OPTIONS = [['all', 'All plans'], ...PAID_PLANS.map((p) => [p, planName(p)] as const)] as const;

export default function Subscriptions() {
  const [plan, setPlan] = useState<PlanFilter>(() => PAID_PLANS.find((p) => p === param('plan')) ?? 'all');
  const [expiring, setExpiring] = useState(() => param('view') === 'expiring');
  const values = { plan: plan === 'all' ? undefined : plan, view: expiring ? 'expiring' : undefined };
  const { data: s, error } = useLoad<AdminSubscriptions>(`subscriptions?${query(values)}`);
  return (
    <>
      <div className="head"><div><h1>Subscriptions</h1><p className="soft">Plans that are running now. Nothing renews by itself: each plan ends after its term.</p></div></div>
      {error && <p role="alert" className="error">{error}</p>}
      {s && <>
        <div className="stats" style={{ marginBottom: 24 }}>
          {s.plans.map((p) => (
            <div key={p.plan} className={`card stat${plan === p.plan ? ' sky' : ''}`}>
              <span>{planName(p.plan)}</span><strong>{p.active.toLocaleString('en-IN')}</strong>
              <span className="soft small">{inr(p.income30dPaise)} in the last 30 days</span>
            </div>
          ))}
          <div className="card stat"><span>Ending in 7 days</span><strong>{s.expiring7d.toLocaleString('en-IN')}</strong><span className="soft small">of {s.active.toLocaleString('en-IN')} paid members</span></div>
        </div>
        <div className="toolbar">
          <Filters label="Plan" value={plan} options={PLAN_OPTIONS} onChange={(p) => { setPlan(p); setParams({ ...values, plan: p === 'all' ? undefined : p }); }} />
          <label className="row" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={expiring}
            onChange={(e) => { setExpiring(e.target.checked); setParams({ ...values, view: e.target.checked ? 'expiring' : undefined }); }} />Only those ending in 7 days</label>
        </div>
        {s.rows.length ? <UserTable rows={s.rows} ends /> : <p className="soft">No paid plans match.</p>}
        {s.rows.length === 200 && <p className="soft small" style={{ marginTop: 8 }}>Showing the 200 that end soonest.</p>}
      </>}
    </>
  );
}
