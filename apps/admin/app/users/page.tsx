'use client';
import { FormEvent, useState } from 'react';
import type { AdminUserRow, AdminUsers } from '@app/shared';
import { param, query, setParams, usePaged } from '../lib';
import { Filters, More, UserTable } from '../parts';

const FILTERS = [['all', 'Everyone'], ['paid', 'Paid plan'], ['verified', 'Selfie verified'], ['kyc', 'KYC done'], ['calls', 'Taking calls'], ['banned', 'Banned'], ['deleted', 'Deleted']] as const;
type Filter = (typeof FILTERS)[number][0];
const SORTS = [['new', 'Newest first'], ['active', 'Recently active']] as const;
type Sort = (typeof SORTS)[number][0];

export default function Users() {
  const [filter, setFilter] = useState<Filter>(() => FILTERS.find(([f]) => f === param('filter'))?.[0] ?? 'all');
  const [sort, setSort] = useState<Sort>(() => (param('sort') === 'active' ? 'active' : 'new'));
  const [search, setSearch] = useState(() => param('search') ?? ''), [typed, setTyped] = useState(search);
  const values = { filter: filter === 'all' ? undefined : filter, sort: sort === 'new' ? undefined : sort, search: search || undefined };
  const list = usePaged<AdminUserRow, AdminUsers>(`users?${query(values)}`, (p) => p.rows);
  const change = (next: Partial<typeof values>) => setParams({ ...values, ...next });

  const submit = (e: FormEvent) => { e.preventDefault(); setSearch(typed.trim()); change({ search: typed.trim() || undefined }); };
  return (
    <>
      <div className="head"><h1>Users</h1>{list.page && <p className="soft">{list.page.total.toLocaleString('en-IN')} {list.page.total === 1 ? 'person' : 'people'}</p>}</div>
      <div className="toolbar">
        <form className="search" role="search" onSubmit={submit}>
          <input aria-label="Search by name or phone" placeholder="Name, or 4+ digits of the phone number" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="primary">Search</button>
          {search && <button type="button" className="quiet" onClick={() => { setTyped(''); setSearch(''); change({ search: undefined }); }}>Clear</button>}
        </form>
        <label className="row" style={{ fontWeight: 400 }}><span className="soft">Order</span>
          <select style={{ width: 'auto' }} value={sort} onChange={(e) => { const s = e.target.value as Sort; setSort(s); change({ sort: s === 'new' ? undefined : s }); }}>
            {SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></label>
      </div>
      <div style={{ marginBottom: 16 }}><Filters label="Show" value={filter} options={FILTERS} onChange={(f) => { setFilter(f); change({ filter: f === 'all' ? undefined : f }); }} /></div>
      {list.error && <p role="alert" className="error">{list.error}</p>}
      {list.page && (list.rows.length ? <><UserTable rows={list.rows} /><More more={list.more} busy={list.busy} shown={list.rows.length} total={list.page.total} /></>
        : <p className="soft">{search ? `No one matches “${search}”.` : 'No one here yet.'}</p>)}
      <p className="soft small" style={{ marginTop: 16 }}>Phone numbers are shown by their last 4 digits. Open a person to see their plan, payments and history.</p>
    </>
  );
}
