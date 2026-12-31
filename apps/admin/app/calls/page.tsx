'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { AdminCalls } from '@app/shared';
import { inr, mins, useLoad, when, words } from '../lib';
import { Filters } from '../parts';

const RANGES = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']] as const;
type Range = (typeof RANGES)[number][0];
const person = (p: { userId: string; name: string | null }) => <Link href={`/people/${p.userId}`}>{p.name ?? 'Deleted account'}</Link>;

export default function Calls() {
  const [days, setDays] = useState<Range>('7');
  const { data: c, error } = useLoad<AdminCalls>(`calls?days=${days}`);
  return (
    <>
      <div className="head"><div><h1>Calls</h1><p className="soft">Paid calls in the Calling area. The caller pays in Sparks; the person who answers earns 20%.</p></div>
        <Filters label="Period" value={days} options={RANGES} onChange={setDays} /></div>
      {error && <p role="alert" className="error">{error}</p>}
      {c && <>
        <div className="stats">
          <div className="card sky stat"><span>Paid calls</span><strong>{c.totals.count.toLocaleString('en-IN')}</strong><span className="soft small">{mins(c.totals.minutes)}</span></div>
          <div className="card stat"><span className="soft">Spent on calls</span><strong>{inr(c.totals.valuePaise)}</strong></div>
          <div className="card stat"><span className="soft">Earned by those answering</span><strong>{inr(c.totals.earnerPaise)}</strong></div>
          <div className="card stat"><span className="soft">Profit</span><strong>{inr(c.totals.profitPaise)}</strong></div>
        </div>
        <div className="wide-left section">
          <div className="stack"><h2>Recent calls</h2>
            {c.rows.length ? <div className="table"><table>
              <thead><tr><th>When</th><th>Caller</th><th>Answered by</th><th>Type</th><th className="num">Length</th><th className="num">Sparks</th><th className="num">Value</th></tr></thead>
              <tbody>{c.rows.map((r) => (
                <tr key={r.id}><td>{when(r.createdAt)}</td><td>{person(r.caller)}</td><td>{person(r.callee)}</td>
                  <td>{r.video ? 'Video' : 'Voice'}{r.status !== 'ANSWERED' && <span className="soft"> · {words(r.status)}</span>}</td>
                  <td className="num">{r.sparks ? mins(r.minutes) : '–'}</td><td className="num">{r.sparks || '–'}</td><td className="num">{r.valuePaise ? inr(r.valuePaise) : '–'}</td></tr>
              ))}</tbody></table></div> : <p className="soft">No calls in this period.</p>}
            {c.rows.length === 100 && <p className="soft small">Showing the latest 100.</p>}
          </div>
          <div className="stack"><h2>Top earners</h2>
            {c.top.length ? <div className="table"><table>
              <thead><tr><th>Person</th><th className="num">Calls</th><th className="num">Earned</th></tr></thead>
              <tbody>{c.top.map((t) => <tr key={t.userId}><td>{person(t)}<br /><span className="soft small">{mins(t.minutes)}</span></td><td className="num">{t.calls}</td><td className="num">{inr(t.earnedPaise)}</td></tr>)}</tbody>
            </table></div> : <p className="soft">No one has earned from calls in this period.</p>}
          </div>
        </div>
      </>}
    </>
  );
}
