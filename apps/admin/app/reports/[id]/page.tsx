'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ReportDetail } from '@app/shared';
import { REPORT_REASONS } from '@app/shared';
import { nameOf, useDecide, useLoad, when, words } from '../../lib';

export default function Report() {
  const { id } = useParams<{ id: string }>(), { data: r, error, load } = useLoad<ReportDetail>(`reports/${id}`), d = useDecide(load);
  const [note, setNote] = useState('');
  if (!r) return error ? <p role="alert" className="error">{error}</p> : null;
  const { profile, messages } = r.evidence, name = r.reportedName ?? 'Deleted account';
  const settle = (action: 'BAN' | 'DISMISS') => void d.decide(`reports/${id}`, { action, note });
  return (
    <div className="stack" style={{ gap: 20 }}>
      <Link href="/reports">All reports</Link>
      <div><h1 style={{ margin: 0 }}>{nameOf(REPORT_REASONS, r.reason)}</h1>
        <p className="soft">About <Link href={`/people/${r.reportedId}`}>{name}</Link>, by <Link href={`/people/${r.reporterId}`}>this person</Link>, {when(r.createdAt)}. {r.openAgainst > 1 && `${r.openAgainst} open reports about ${name}.`}</p></div>
      {r.details && <div className="card"><h2>What they said</h2><p>{r.details}</p></div>}
      <div className="split">
        <div className="card"><h2>Messages when reported</h2>
          {messages.length ? [...messages].reverse().map((m, i) => (
            <div key={i} className={`msg ${m.senderId === r.reportedId ? 'them' : ''}`}><strong>{m.senderId === r.reportedId ? name : 'Reporter'}</strong> <span className="soft">{when(m.createdAt)}</span><br />{m.body}</div>
          )) : <p className="soft">They had no chat.</p>}</div>
        <div className="stack">
          <div className="card"><h2>Profile when reported</h2>{profile.bio && <p>{profile.bio}</p>}{profile.prompts.map((p, i) => <p key={i}>{p}</p>)}<Link href={`/people/${r.reportedId}`}>Photos and history</Link></div>
          {r.status === 'OPEN' ? <div className="card">
            <label>Your reason (kept in the record)<textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {d.error && <p role="alert" className="error">{d.error}</p>}
            <div className="row"><button className="danger" disabled={d.busy || !note.trim()} onClick={() => settle('BAN')}>Ban {name}</button><button disabled={d.busy || !note.trim()} onClick={() => settle('DISMISS')}>No action needed</button></div>
            <p className="soft">A ban signs them out, closes their chats and settles every open report about them.</p>
          </div> : <div className="card"><h2>{r.status === 'ACTIONED' ? 'Banned' : words(r.status)}</h2><p>{r.note}</p></div>}
        </div>
      </div>
    </div>
  );
}
