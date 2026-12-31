'use client';
import type { VerificationTask } from '@app/shared';
import { VERIFY_POSES, VERIFY_REJECT_REASONS } from '@app/shared';
import { nameOf, useDecide, useLoad, when } from '../lib';
import { PersonLine, Thumbs, Verdict } from '../parts';

export default function Selfies() {
  const { data, error, load } = useLoad<VerificationTask[]>('verifications'), d = useDecide(load);
  return (
    <><h1>Selfies to check</h1>
      {(error || d.error) && <p role="alert" className="error">{error || d.error}</p>}
      {data && !data.length && <p className="soft">Nothing waiting.</p>}
      <div className="stack">{data?.map((t) => (
        <article key={t.id} className="card split">
          <img className="big" src={t.url} alt={`Selfie from ${t.person.name ?? 'someone'}`} />
          <div className="stack">
            <div><PersonLine p={t.person} /><p className="soft">{when(t.createdAt)}</p></div>
            <p><strong>Pose asked for:</strong> {nameOf(VERIFY_POSES, t.pose)}</p>
            <p className="soft">Check the pose, then compare the face with every photo. The selfie is deleted once you decide.</p>
            <Thumbs photos={t.person.photos} />
            <Verdict reasons={VERIFY_REJECT_REASONS} busy={d.busy} approveText="Same person, verify" onDecide={(b) => void d.decide(`verifications/${t.id}`, b)} />
          </div>
        </article>
      ))}</div></>
  );
}
