'use client';
import { KeyboardEvent, useState } from 'react';
import { inr } from './lib';

export interface IncomeDay { day: string; plansPaise: number; otherPaise: number }

const W = 720, H = 240, L = 64, R = 8, T = 12, B = 28, GAP = 2, RADIUS = 4;
const SERIES = [
  { key: 'plansPaise', name: 'Dating plans', color: 'var(--series-1)' },
  { key: 'otherPaise', name: 'Boosts, bouquets and Sparks', color: 'var(--series-2)' },
] as const;

/** A step of 1, 2 or 5 times a power of ten, so the axis reads in round rupees. */
function niceStep(maxRupees: number, ticks = 4) {
  const raw = Math.max(maxRupees, 100) / ticks, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}
/** A bar segment with only its top corners rounded; the bottom sits square on the baseline or the segment below. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}
const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Income per day, stacked: dating plans at the bottom, everything else above. */
export function IncomeChart({ days }: { days: IncomeDay[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = days.map((d) => d.plansPaise + d.otherPaise);
  const step = niceStep(Math.max(0, ...totals) / 100), top = step * 4;
  const plotW = W - L - R, plotH = H - T - B, band = plotW / days.length, barW = Math.max(4, band * 0.62);
  const y = (rupeesValue: number) => T + plotH - (rupeesValue / top) * plotH;
  const sum = totals.reduce((a, b) => a + b, 0);
  const best = totals.indexOf(Math.max(...totals));

  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    setHover((h) => {
      if (e.key === 'Home') return 0;
      if (e.key === 'End') return days.length - 1;
      const at = h ?? (e.key === 'ArrowLeft' ? days.length : -1);
      return Math.min(days.length - 1, Math.max(0, at + (e.key === 'ArrowRight' ? 1 : -1)));
    });
  };
  const d = hover === null ? null : days[hover];

  return (
    <div className="stack">
      <div className="legend" aria-hidden>{SERIES.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}</div>
      <div className="chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} onKeyDown={keys} onBlur={() => setHover(null)}
          aria-label={`Income for the last ${days.length} days: ${inr(sum)} in all${sum ? `, highest on ${label(days[best].day)} at ${inr(totals[best])}` : ''}. Use the arrow keys to read each day.`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line className="grid-line" x1={L} x2={W - R} y1={y(step * i)} y2={y(step * i)} />
              <text className="axis" x={L - 8} y={y(step * i) + 4} textAnchor="end">{rupees(step * i)}</text>
            </g>
          ))}
          {days.map((day, i) => {
            const x = L + i * band + (band - barW) / 2, plans = day.plansPaise / 100, other = day.otherPaise / 100;
            const hPlans = (plans / top) * plotH, hOther = (other / top) * plotH;
            const yPlans = T + plotH - hPlans, gap = hPlans > 0 && hOther > 0 ? GAP : 0, yOther = yPlans - gap - hOther;
            return (
              <g key={day.day}>
                {hover === i && <rect x={L + i * band} y={T} width={band} height={plotH} fill="var(--raised)" />}
                {hPlans > 0 && (hOther > 0
                  ? <rect x={x} y={yPlans} width={barW} height={hPlans} fill={SERIES[0].color} />
                  : <path d={topRounded(x, yPlans, barW, hPlans, RADIUS)} fill={SERIES[0].color} />)}
                {hOther > 0 && <path d={topRounded(x, yOther, barW, hOther, RADIUS)} fill={SERIES[1].color} />}
              </g>
            );
          })}
          {/* Every 7th day, counted back from today, so the latest day is always labelled and none collide. */}
          {days.map((day, i) => (days.length - 1 - i) % 7 === 0 && (
            <text key={day.day} className="axis" x={L + i * band + band / 2} y={H - 8} textAnchor={i === days.length - 1 ? 'end' : 'middle'}>{label(day.day)}</text>
          ))}
          {/* Hit targets: the whole column, wider than the bar. */}
          {days.map((day, i) => (
            <rect key={day.day} x={L + i * band} y={T} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
          ))}
        </svg>
        {d && hover !== null && (
          <div className="tip" style={{ left: `${Math.min(86, Math.max(14, ((L + hover * band + band / 2) / W) * 100))}%` }} aria-live="polite">
            <strong>{label(d.day)}</strong>
            {SERIES.map((s) => <span key={s.key} style={{ display: 'block' }}>{s.name}: {inr(d[s.key])}</span>)}
            <span style={{ display: 'block' }}>Total: {inr(d.plansPaise + d.otherPaise)}</span>
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <div className="table" style={{ marginTop: 8 }}><table>
          <thead><tr><th>Day</th><th className="num">Dating plans</th><th className="num">Boosts, bouquets and Sparks</th><th className="num">Total</th></tr></thead>
          <tbody>{[...days].reverse().map((x) => (
            <tr key={x.day}><td>{label(x.day)}</td><td className="num">{inr(x.plansPaise)}</td><td className="num">{inr(x.otherPaise)}</td><td className="num">{inr(x.plansPaise + x.otherPaise)}</td></tr>
          ))}</tbody>
        </table></div>
      </details>
    </div>
  );
}
