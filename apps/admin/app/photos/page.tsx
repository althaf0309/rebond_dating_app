'use client';
import type { PhotoTask } from '@app/shared';
import { PHOTO_REJECT_REASONS } from '@app/shared';
import { useDecide, useLoad, when } from '../lib';
import { PersonLine, Thumbs, Verdict } from '../parts';

export default function Photos() {
  const { data, error, load } = useLoad<PhotoTask[]>('photos'), d = useDecide(load);
  return (
    <><h1>Photos to check</h1>
      {(error || d.error) && <p role="alert" className="error">{error || d.error}</p>}
      {data && !data.length && <p className="soft">Nothing waiting.</p>}
      <div className="grid">{data?.map((t) => (
        <article key={t.id} className="card">
          <img className="big" src={t.url} alt={`New photo from ${t.person.name ?? 'someone'}`} />
          <div><PersonLine p={t.person} /><p className="soft">{when(t.createdAt)}</p></div>
          <Thumbs photos={t.person.photos} skip={t.id} />
          <Verdict reasons={PHOTO_REJECT_REASONS} busy={d.busy} onDecide={(b) => void d.decide(`photos/${t.id}`, b)} />
        </article>
      ))}</div></>
  );
}
