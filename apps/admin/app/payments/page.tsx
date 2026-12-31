'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { AdminOrder, AdminOrders } from '@app/shared';
import { inr, itemName, param, query, setParams, usePaged, when } from '../lib';
import { Filters, More } from '../parts';

const STATUSES = [['all', 'All'], ['PAID', 'Paid'], ['CREATED', 'Not finished'], ['FAILED', 'Failed']] as const;
const KINDS = [['all', 'Everything'], ['PLAN', 'Dating plans'], ['BOOST', 'Boosts'], ['BOUQUET', 'Bouquets'], ['SPARKS', 'Sparks']] as const;
type Status = (typeof STATUSES)[number][0]; type Kind = (typeof KINDS)[number][0];
const STATUS_CHIP = { PAID: ['good', 'Paid'], CREATED: ['', 'Not finished'], FAILED: ['bad', 'Failed'] } as const;

export default function Payments() {
  const [status, setStatus] = useState<Status>(() => STATUSES.find(([v]) => v === param('status'))?.[0] ?? 'all');
  const [kind, setKind] = useState<Kind>(() => KINDS.find(([v]) => v === param('kind'))?.[0] ?? 'all');
  const values = { status: status === 'all' ? undefined : status, kind: kind === 'all' ? undefined : kind };
  const list = usePaged<AdminOrder, AdminOrders>(`orders?${query(values)}`, (p) => p.rows);
  return (
    <>
      <div className="head"><div><h1>Payments</h1><p className="soft">Every checkout through Razorpay, newest first. Amounts include GST.</p></div>
        {list.page && <div className="card sky stat"><span>Paid{kind !== 'all' ? `, ${KINDS.find(([v]) => v === kind)![1].toLowerCase()}` : ''}</span><strong>{inr(list.page.paidPaise)}</strong><span className="soft small">{list.page.paidCount.toLocaleString('en-IN')} payments in all</span></div>}
      </div>
      <div className="toolbar">
        <Filters label="Status" value={status} options={STATUSES} onChange={(v) => { setStatus(v); setParams({ ...values, status: v === 'all' ? undefined : v }); }} />
        <Filters label="Bought" value={kind} options={KINDS} onChange={(v) => { setKind(v); setParams({ ...values, kind: v === 'all' ? undefined : v }); }} />
      </div>
      {list.error && <p role="alert" className="error">{list.error}</p>}
      {list.page && (list.rows.length ? <>
        <div className="table"><table>
          <thead><tr><th>When</th><th>Person</th><th>Bought</th><th className="num">Amount</th><th>Status</th><th>Razorpay payment</th></tr></thead>
          <tbody>{list.rows.map((o) => (
            <tr key={o.id}>
              <td>{when(o.paidAt ?? o.createdAt)}</td><td><Link href={`/people/${o.person.userId}`}>{o.person.name ?? 'Deleted account'}</Link></td>
              <td>{itemName(o.sku)}</td><td className="num">{inr(o.amountPaise)}</td>
              <td><span className={`chip ${STATUS_CHIP[o.status][0]}`}>{STATUS_CHIP[o.status][1]}</span></td>
              <td>{o.providerPaymentId ? <code>{o.providerPaymentId}</code> : <span className="soft">{o.provider === 'razorpay' ? '–' : o.provider}</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
        <More more={list.more} busy={list.busy} shown={list.rows.length} />
      </> : <p className="soft">No payments match.</p>)}
    </>
  );
}
