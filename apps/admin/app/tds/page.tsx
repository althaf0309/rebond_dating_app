'use client';
import { useState } from 'react';
import type { AdminTds, TdsEntry } from '@app/shared';
import { inr, useLoad, when, words } from '../lib';

const QUARTERS = [[1, 'Q1, April to June'], [2, 'Q2, July to September'], [3, 'Q3, October to December'], [4, 'Q4, January to March']] as const;
const rupees = (paise: number) => (paise / 100).toFixed(2);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** One row per withdrawal, for the CA's TDS return software. Quotes every field, since names can hold commas. */
function download(r: AdminTds) {
  const head = ['Date (IST)', 'Name on PAN', 'PAN', 'Section', 'Amount paid or credited (Rs)', 'TDS (Rs)', 'Rate (%)', 'Status', 'Payout id'];
  const row = (e: TdsEntry) => [
    new Date(e.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), e.name ?? '', e.pan ?? '', r.section,
    rupees(e.grossPaise), rupees(e.tdsPaise), String(e.ratePct), words(e.status), e.payoutId,
  ];
  const csv = [head, ...r.entries.map(row)].map((cells) => cells.map((c) => `"${c.replaceAll('"', '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `tds-${r.year}-q${r.quarter}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Administrators only. It lists full PANs, so opening it is written to the audit log. */
export default function Tds() {
  const [pick, setPick] = useState<{ year?: string; quarter?: number }>({});
  const { data: r, error } = useLoad<AdminTds>(`tds${pick.year ? `?year=${pick.year}&quarter=${pick.quarter}` : ''}`);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <h1>TDS</h1>
      {r && <p className="soft" style={{ maxWidth: 760 }}>
        Tax deducted at source from withdrawals of call earnings, under section {r.section} at {r.ratePct}%. Nothing is deducted until a person&apos;s
        withdrawals in a financial year pass {inr(r.thresholdPaise)}; then the whole year is caught up. Deposit each month&apos;s TDS by its date,
        file the quarterly TDS return, and issue TDS certificates from TRACES. Opening this page is recorded in the audit log.
      </p>}
      {error && <p role="alert" className="error">{error}</p>}
      {r && <>
        <div className="row" style={{ margin: '16px 0' }}>
          <label>Financial year<select value={r.year} onChange={(e) => setPick({ year: e.target.value, quarter: r.quarter })}>
            {r.years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
          <label>Quarter<select value={r.quarter} onChange={(e) => setPick({ year: r.year, quarter: Number(e.target.value) })}>
            {QUARTERS.map(([q, text]) => <option key={q} value={q}>{text}</option>)}</select></label>
          <button className="primary" disabled={!r.entries.length} onClick={() => download(r)} style={{ alignSelf: 'flex-end' }}>Download CSV for the TDS return</button>
        </div>

        <div className="stats">
          <div className="card stat"><span className="soft">TDS deducted</span><strong>{inr(r.totals.tdsPaise)}</strong></div>
          <div className="card stat"><span className="soft">Withdrawn</span><strong>{inr(r.totals.grossPaise)}</strong><span className="soft">{r.totals.people} {r.totals.people === 1 ? 'person' : 'people'}</span></div>
        </div>

        <h2 style={{ margin: '24px 0 12px' }}>Deposits</h2>
        <table><thead><tr><th>Month</th><th className="num">Withdrawn</th><th className="num">TDS</th><th>Deposit by</th></tr></thead>
          <tbody>{r.months.map((m) => (
            <tr key={m.month}><td>{monthName(m.month)}</td><td className="num">{inr(m.grossPaise)}</td><td className="num">{inr(m.tdsPaise)}</td>
              <td className={m.tdsPaise && m.dueDate < today ? 'error' : undefined}>{m.tdsPaise ? day(m.dueDate) : 'Nothing to deposit'}</td></tr>
          ))}</tbody></table>

        <h2 style={{ margin: '24px 0 12px' }}>Withdrawals</h2>
        {!r.entries.length ? <p className="soft">No withdrawals in this quarter.</p> : (
          <table><thead><tr><th>Date</th><th>Name on PAN</th><th>PAN</th><th className="num">Withdrawn</th><th className="num">TDS</th><th>Status</th></tr></thead>
            <tbody>{r.entries.map((e) => (
              <tr key={e.payoutId}><td>{when(e.date)}</td><td>{e.name ?? <span className="error">No approved KYC</span>}</td><td style={{ letterSpacing: '0.06em' }}>{e.pan ?? ''}{e.panInoperative && <div className="error" style={{ letterSpacing: 0 }}>Not linked to Aadhaar</div>}</td>
                <td className="num">{inr(e.grossPaise)}</td><td className="num">{e.tdsPaise ? `${inr(e.tdsPaise)} at ${e.ratePct}%` : ''}</td><td>{words(e.status)}</td></tr>
            ))}</tbody></table>
        )}
      </>}
    </>
  );
}
