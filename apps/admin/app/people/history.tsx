import Link from 'next/link';
import type { AuditEntry } from '@app/shared';
import { itemName, when, words } from '../lib';

export function History({ rows, linked }: { rows: AuditEntry[]; linked?: boolean }) {
  if (!rows.length) return <p className="soft">Nothing yet.</p>;
  return (
    <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Note</th>{linked && <th>Person</th>}</tr></thead>
      <tbody>{rows.map((e) => (
        <tr key={e.id}><td>{when(e.createdAt)}</td><td>{e.admin}</td><td>{words(e.action)}</td><td>{String(e.details.note ?? (e.details.reason ? words(String(e.details.reason)) : ''))}{Array.isArray(e.details.changes) && <span className="soft small" style={{ display: 'block' }}>{(e.details.changes as { sku: string; from: number; to: number }[]).map((c) => `${itemName(c.sku)} ₹${c.from} → ₹${c.to}`).join(', ')}</span>}</td>
          {linked && <td>{/^(STAFF|PRICES)_/.test(e.action) ? <span className="soft">–</span> : <Link href={`/people/${e.targetId}`}>Open</Link>}</td>}</tr>
      ))}</tbody></table>
  );
}
