'use client';
import { useState } from 'react';
import type { AdminRevenue } from '@app/shared';
import { REVENUE_SPLIT } from '@app/shared';
import { inr, useLoad } from '../lib';

const RANGES = [7, 30, 90, 365] as const;
const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '');

export default function Money() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const { data: r, error } = useLoad<AdminRevenue>(`revenue?days=${days}`);
  const sold = r ? r.sales.plansPaise + r.sales.boostsPaise + r.sales.bouquetsPaise + r.sales.sparksPaise : 0;
  const profitShare = 100 - REVENUE_SPLIT.earner - REVENUE_SPLIT.platform - REVENUE_SPLIT.running;
  return (
    <>
      <h1>Money</h1>
      <div className="row" role="tablist" aria-label="Period" style={{ marginBottom: 20 }}>
        {RANGES.map((d) => <button key={d} role="tab" aria-selected={days === d} className={days === d ? 'primary' : undefined} onClick={() => setDays(d)}>Last {d} days</button>)}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {r && <div className="stack" style={{ gap: 24 }}>
        <section className="card">
          <h2>Sales</h2>
          <p className="soft">What people paid, GST included. Sparks are only earned when they are spent on calls, below.</p>
          <table><tbody>
            {([['Dating plans', r.sales.plansPaise], ['Boosts', r.sales.boostsPaise], ['Bouquets', r.sales.bouquetsPaise], ['Sparks', r.sales.sparksPaise]] as const).map(([k, v]) => (
              <tr key={k}><td>{k}</td><td className="num">{inr(v)}</td><td className="num soft">{pct(v, sold)}</td></tr>
            ))}
            <tr><td><strong>Total, {r.sales.orders} orders</strong></td><td className="num"><strong>{inr(sold)}</strong></td><td /></tr>
          </tbody></table>
        </section>

        <section className="card">
          <h2>Paid calls</h2>
          <p className="soft">{r.calls.count === 1 ? '1 call' : `${r.calls.count} calls`}, {Math.round(r.calls.minutes)} minutes ({Math.round(r.calls.voiceMinutes)} voice, {Math.round(r.calls.videoMinutes)} video). Each minute&apos;s value is shared like this:</p>
          <table><tbody>
            {([['People who answered', r.calls.earnerPaise, REVENUE_SPLIT.earner], ['Platform charge (GST, Razorpay)', r.calls.platformPaise, REVENUE_SPLIT.platform],
              ['Running costs', r.calls.runningPaise, REVENUE_SPLIT.running], ['Profit', r.calls.profitPaise, profitShare]] as const).map(([k, v, p]) => (
              <tr key={k}><td>{k}</td><td className="num soft">{p}%</td><td className="num">{inr(v)}</td></tr>
            ))}
            <tr><td><strong>Spent on calls</strong></td><td /><td className="num"><strong>{inr(r.calls.valuePaise)}</strong></td></tr>
          </tbody></table>
        </section>

        <section>
          <h2 style={{ marginBottom: 12 }}>Owed now</h2>
          <div className="stats">
            <div className="card stat"><span className="soft">Payouts to send</span><strong>{inr(r.payouts.requestedPaise)}</strong><span className="soft">{r.payouts.requestedCount} requests</span></div>
            <div className="card stat"><span className="soft">Being sent by RazorpayX</span><strong>{inr(r.payouts.sendingPaise)}</strong></div>
            <div className="card stat"><span className="soft">Earned, not yet asked for</span><strong>{inr(r.earningsHeldPaise)}</strong></div>
            <div className="card stat"><span className="soft">Unspent Sparks</span><strong>{inr(r.unspent.valuePaise)}</strong><span className="soft">{r.unspent.sparks.toLocaleString('en-IN')} Sparks still to be used</span></div>
            <div className="card stat"><span className="soft">Paid out in this period</span><strong>{inr(r.payouts.paidPaise)}</strong>{!!r.payouts.paidTdsPaise && <span className="soft">{inr(r.payouts.paidTdsPaise)} of it is TDS to deposit</span>}</div>
          </div>
        </section>
      </div>}
    </>
  );
}
