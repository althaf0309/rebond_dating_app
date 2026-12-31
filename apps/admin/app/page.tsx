'use client';
import Link from 'next/link';
import type { AdminOverview } from '@app/shared';
import { IncomeChart } from './chart';
import { inr, mins, planName, useLoad } from './lib';
import { isAdmin, useAdmin } from './shell';

const n = (v: number) => v.toLocaleString('en-IN');

export default function Overview() {
  const me = useAdmin(), admin = isAdmin(me);
  const { data: o, error } = useLoad<AdminOverview>('overview');
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const queues = o ? ([
    ['/reports', 'Reports', o.queues.reports], ['/photos', 'Photos to check', o.queues.photos], ['/selfies', 'Selfies to check', o.queues.verifications],
    ...(admin ? [['/kyc', 'KYC to review', o.queues.kyc], ['/payouts', 'Payouts to send', o.queues.payouts]] : []),
  ] as [string, string, number][]) : [];
  const waiting = queues.reduce((a, [, , v]) => a + v, 0);

  return (
    <>
      <div className="head"><div><h1>Overview</h1><p className="soft">{today}</p></div></div>
      {error && <p role="alert" className="error">{error}</p>}
      {o && <>
        <section className="stack">
          <h2>{waiting ? `${n(waiting)} waiting for the team` : 'Nothing waiting for the team'}</h2>
          <div className="queues">{queues.map(([href, text, v]) => (
            <Link key={href} href={href} className={v ? 'waiting' : undefined}><strong>{n(v)}</strong><span>{text}</span></Link>
          ))}</div>
        </section>

        {o.money && <section className="section">
          <h2>Income</h2>
          <div className="stats">
            <div className="card sky stat"><span>Today</span><strong>{inr(o.money.todayPaise)}</strong></div>
            <div className="card sky stat"><span>This month</span><strong>{inr(o.money.monthPaise)}</strong></div>
            <div className="card sky stat"><span>Last 30 days</span><strong>{inr(o.money.last30Paise)}</strong></div>
          </div>
          <div className="wide-left">
            <div className="card"><h3>Income per day, last 30 days</h3><IncomeChart days={o.money.daily} /><p className="soft small">What people paid, GST included, by the day it was paid (India time).</p></div>
            <div className="stack">
              <div className="card">
                <h3>Paid members</h3>
                <table><tbody>{o.money.paidByPlan.map((p) => (
                  <tr key={p.plan}><td><Link href={`/subscriptions?plan=${p.plan}`}>{planName(p.plan)}</Link></td><td className="num">{n(p.active)}</td></tr>
                ))}<tr><td><strong>All paid plans</strong></td><td className="num"><strong>{n(o.users.paid)}</strong></td></tr></tbody></table>
                {!!o.money.expiring7d && <Link href="/subscriptions?view=expiring">{o.money.expiring7d === 1 ? '1 plan ends' : `${n(o.money.expiring7d)} plans end`} in the next 7 days</Link>}
              </div>
              <div className="card">
                <h3>Calling area today</h3>
                <p><strong>{n(o.money.callsToday)}</strong> paid {o.money.callsToday === 1 ? 'call' : 'calls'}, {mins(o.money.callMinutesToday)}</p>
                <Link href="/calls">See calls</Link>
              </div>
              {!!o.money.payoutsToSend && <div className="card">
                <h3>Payouts to send</h3>
                <p><strong>{inr(o.money.payoutsToSendPaise)}</strong> to {o.money.payoutsToSend === 1 ? '1 person' : `${n(o.money.payoutsToSend)} people`}, after TDS</p>
                <Link href="/payouts">Review payouts</Link>
              </div>}
            </div>
          </div>
        </section>}

        <section className="section">
          <h2>People</h2>
          <div className="stats">
            {([
              ['Accounts', o.users.total, admin ? '/users' : undefined], ['Joined this week', o.users.new7d], ['Joined in 30 days', o.users.new30d],
              ['Active today', o.users.activeToday], ['Paid members', o.users.paid, admin ? '/users?filter=paid' : undefined], ['Selfie verified', o.users.verified],
              ['KYC done', o.users.kyc], ['Taking calls', o.users.takingCalls], ['Banned', o.users.banned, admin ? '/users?filter=banned' : undefined],
            ] as [string, number, string?][]).map(([k, v, href]) => (
              <div key={k} className="card stat">{href ? <Link href={href}><span className="soft">{k}</span><strong>{n(v)}</strong></Link> : <><span className="soft">{k}</span><strong>{n(v)}</strong></>}</div>
            ))}
          </div>
        </section>
      </>}
    </>
  );
}
