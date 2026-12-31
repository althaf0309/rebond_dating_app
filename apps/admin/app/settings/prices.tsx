import { useMemo, useState } from 'react';
import type { PriceRow, Sku } from '@app/shared';
import { MAX_PRICE_INR, PAID_PLANS, PLANS, SKUS, SPARKS_PER_MINUTE, TERM_IDS, TERMS, VIDEO_SPARKS_PER_MINUTE, MIN_PAYOUT_INR, skuOf } from '@app/shared';
import { api, decided, itemName, when } from '../lib';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const EXTRAS = (Object.keys(SKUS) as Sku[]).filter((k) => SKUS[k].kind !== 'PLAN');
const parse = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_PRICE_INR;

/** Things that are allowed but usually a mistake: a bigger pack or longer plan that costs more per unit. */
function checks(price: (k: Sku) => number) {
  const out: string[] = [];
  for (const p of PAID_PLANS) {
    const monthly = (['1M', '3M', '6M'] as const).map((t) => [t, price(skuOf(p, t)) / TERMS[t].months] as const);
    for (let i = 1; i < monthly.length; i++) {
      if (monthly[i][1] > monthly[i - 1][1]) out.push(`${PLANS[p].name}: ${TERMS[monthly[i][0]].en} costs more a month than ${TERMS[monthly[i - 1][0]].en}.`);
    }
  }
  for (const t of TERM_IDS) {
    for (let i = 1; i < PAID_PLANS.length; i++) {
      const lower = PAID_PLANS[i - 1], higher = PAID_PLANS[i];
      if (price(skuOf(higher, t)) < price(skuOf(lower, t))) out.push(`${TERMS[t].en}: ${PLANS[higher].name} is cheaper than ${PLANS[lower].name}.`);
    }
  }
  for (const kind of ['BOOST', 'BOUQUET', 'SPARKS'] as const) {
    const packs = EXTRAS.filter((k) => SKUS[k].kind === kind).map((k) => [k, price(k) / (SKUS[k] as { count: number }).count] as const);
    for (let i = 1; i < packs.length; i++) if (packs[i][1] > packs[i - 1][1]) out.push(`${itemName(packs[i][0])} costs more each than ${itemName(packs[i - 1][0])}.`);
  }
  return out;
}

export function PriceEditor({ rows, canEdit, onSaved }: { rows: PriceRow[]; canEdit: boolean; onSaved: () => Promise<void> }) {
  const live = useMemo(() => new Map(rows.map((r) => [r.sku, r])), [rows]);
  const [draft, setDraft] = useState<Partial<Record<Sku, string>>>({});
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState('');

  const text = (k: Sku) => draft[k] ?? String(live.get(k)!.priceInr);
  const value = (k: Sku) => parse(text(k));
  const shown = (k: Sku) => (valid(value(k)) ? value(k) : live.get(k)!.priceInr);
  const changes = (Object.keys(draft) as Sku[]).filter((k) => valid(value(k)) && value(k) !== live.get(k)!.priceInr);
  const invalid = (Object.keys(draft) as Sku[]).filter((k) => !valid(value(k)));
  const warnings = checks(shown);
  const last = rows.filter((r) => r.updatedAt).sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!))[0];

  const save = async () => {
    const list = changes.map((k) => `${itemName(k)}: ${rupees(live.get(k)!.priceInr)} → ${rupees(value(k))}`).join('\n');
    if (!window.confirm(`Change ${changes.length === 1 ? 'this price' : `these ${changes.length} prices`}? New checkouts use them straight away.\n\n${list}`)) return;
    setBusy(true); setError(''); setSaved('');
    try {
      await api('PUT', 'prices', { prices: Object.fromEntries(changes.map((k) => [k, value(k)])), note });
      await onSaved(); decided();
      setDraft({}); setNote(''); setSaved(changes.length === 1 ? 'Price saved. New checkouts use it now.' : `${changes.length} prices saved. New checkouts use them now.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  /**
   * One price: an input for owners, the amount for everyone else, with the default and a per-unit hint.
   * A plain function, not a component, so typing doesn't remount the input and lose focus.
   */
  const cell = (k: Sku, per?: string) => {
    const r = live.get(k)!, v = value(k), bad = draft[k] !== undefined && !valid(v), changed = !bad && v !== r.priceInr;
    const hint = [per, shown(k) !== r.defaultInr && `default ${rupees(r.defaultInr)}`].filter(Boolean).join(' · ');
    const title = r.updatedAt ? `Changed by ${r.updatedBy} on ${when(r.updatedAt)}` : 'Catalog default';
    return (
      <td key={k} className="num" title={title}>
        {canEdit
          ? <span className={`price-input${changed ? ' changed' : ''}${bad ? ' bad' : ''}`}>₹<input inputMode="numeric" aria-label={`Price of ${itemName(k)}, in rupees`} aria-invalid={bad || undefined}
              value={text(k)} onChange={(e) => { const t = e.target.value; setSaved(''); setDraft((d) => ({ ...d, [k]: t })); }} /></span>
          : <strong>{rupees(r.priceInr)}</strong>}
        {hint && <span className="soft small" style={{ display: 'block' }}>{hint}</span>}
      </td>
    );
  };

  return (
    <section className="section">
      <div className="head" style={{ marginBottom: 0 }}>
        <div><h2>Prices</h2>
          <p className="soft">In rupees, GST included. {canEdit ? 'A change applies to new checkouts at once; payments already started keep their price.' : 'Only an owner can change prices.'}</p></div>
        {last && <p className="soft small">Last changed by {last.updatedBy}, {when(last.updatedAt!)}</p>}
      </div>
      <div className="wide-left">
        <div className="table"><table>
          <thead><tr><th>Plan</th>{TERM_IDS.map((t) => <th key={t} className="num">{TERMS[t].en}</th>)}</tr></thead>
          <tbody>{PAID_PLANS.map((p) => (
            <tr key={p}><td>{PLANS[p].name}</td>{TERM_IDS.map((t) => {
              const months = TERMS[t].months;
              return cell(skuOf(p, t), months > 1 ? `${rupees(Math.round(shown(skuOf(p, t)) / months))}/month` : undefined);
            })}</tr>
          ))}</tbody>
        </table></div>
        <div className="table"><table>
          <thead><tr><th>Extras</th><th className="num">Price</th></tr></thead>
          <tbody>{EXTRAS.map((k) => {
            const n = (SKUS[k] as { count: number }).count;
            return <tr key={k}><td>{itemName(k)}</td>{cell(k, n > 1 ? `${rupees(Math.round((shown(k) / n) * 100) / 100)} each` : undefined)}</tr>;
          })}</tbody>
        </table></div>
      </div>
      <p className="soft small">Calls cost {SPARKS_PER_MINUTE} Sparks a minute for voice and {VIDEO_SPARKS_PER_MINUTE} for video. Payouts start at {rupees(MIN_PAYOUT_INR)}. Pack sizes and plan features are set in the app&apos;s catalog.</p>

      {warnings.length > 0 && <div className="card secret" role="status"><h3>Check before saving</h3><ul style={{ margin: 0, paddingLeft: 20 }}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      {canEdit && (changes.length > 0 || invalid.length > 0) && (
        <div className="card" style={{ maxWidth: 640 }}>
          {invalid.length > 0 && <p role="alert" className="error">Each price must be a whole number of rupees from ₹1 to {rupees(MAX_PRICE_INR)}.</p>}
          {changes.length > 0 && <p><strong>{changes.length === 1 ? '1 price changed' : `${changes.length} prices changed`}</strong>: {changes.map((k) => `${itemName(k)} ${rupees(live.get(k)!.priceInr)} → ${rupees(value(k))}`).join(', ')}</p>}
          <label>Why are prices changing?<textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="New year offer, ends 15 January" /></label>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy || !changes.length || invalid.length > 0 || !note.trim()} onClick={() => void save()}>Save {changes.length === 1 ? 'price' : 'prices'}</button>
            <button disabled={busy} onClick={() => { setDraft({}); setError(''); }}>Discard changes</button>
          </div>
        </div>
      )}
      {saved && <p role="status" className="good">{saved}</p>}
    </section>
  );
}
