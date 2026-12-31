'use client';
import type { KycTask, PanCheck } from '@app/shared';
import { KYC_REJECT_REASONS } from '@app/shared';
import { useDecide, useLoad, when } from '../lib';
import { PersonLine, Thumbs, Verdict } from '../parts';

const MATCH: Record<string, [string, string | undefined]> = {
  DIRECT_MATCH: ['Matches', 'good'], GOOD_PARTIAL_MATCH: ['Close match', 'good'], MODERATE_PARTIAL_MATCH: ['Partly matches', undefined],
  POOR_PARTIAL_MATCH: ['Poor match, compare carefully', 'error'], NO_MATCH: ['Does not match', 'error'],
};
const AADHAAR: Record<string, [string, string | undefined]> = {
  Y: ['Linked', 'good'], R: ['Not linked: the PAN is inoperative, so their TDS will be at the no-PAN rate', 'error'], NA: ['Not applicable', undefined],
};

/** What Cashfree found in Income Tax records, or why it could not check. */
function CheckFacts({ c }: { c: PanCheck }) {
  if (c.error) return <p className="error">Not checked with Income Tax records: {c.error}</p>;
  const [match, matchTone] = MATCH[c.nameMatch ?? ''] ?? [c.nameMatch ?? 'Not given', undefined];
  const [aadhaar, aadhaarTone] = AADHAAR[c.aadhaar ?? ''] ?? [c.aadhaar ?? 'Not given', undefined];
  return (
    <dl className="facts">
      <dt>Income Tax records</dt><dd className={c.panStatus === 'VALID' ? 'good' : 'error'}>{c.panStatus === 'VALID' ? 'Valid PAN' : c.panStatus}</dd>
      <dt>Registered name</dt><dd>{c.registeredName ?? 'Not given'}</dd>
      <dt>Name match</dt><dd className={matchTone}>{match}{c.nameScore != null && ` (${c.nameScore}%)`}</dd>
      <dt>Aadhaar</dt><dd className={aadhaarTone}>{aadhaar}</dd>
    </dl>
  );
}

/** Administrators only: full PAN numbers are shown here, and each view is written to the audit log. */
export default function Kyc() {
  const { data, error, load } = useLoad<KycTask[]>('kyc'), d = useDecide(load), check = useDecide(load);
  return (
    <><h1>KYC to check</h1>
      <p className="soft">People must pass this before they can take paid calls or withdraw. Opening this page is recorded in the audit log.</p>
      {(error || d.error) && <p role="alert" className="error">{error || d.error}</p>}
      {data && !data.length && <p className="soft">Nothing waiting.</p>}
      <div className="stack">{data?.map((t) => (
        <article key={t.id} className="card split">
          <img className="big" src={t.url} alt={`PAN card from ${t.person.name ?? 'someone'}`} />
          <div className="stack">
            <div><PersonLine p={t.person} /><p className="soft">Sent {when(t.createdAt)}</p></div>
            <dl className="facts">
              <dt>PAN</dt><dd style={{ letterSpacing: '0.08em' }}>{t.pan}</dd>
              <dt>Name they entered</dt><dd>{t.name}</dd>
              <dt>Date of birth on profile</dt><dd>{new Date(`${t.dateOfBirth}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</dd>
            </dl>
            {t.check ? <CheckFacts c={t.check} /> : <p className="soft">{t.canCheck ? 'Not checked with Income Tax records yet.' : 'Automatic PAN checks are off (Cashfree is not set up).'}</p>}
            {t.canCheck && (!t.check || t.check.error) && (
              <button disabled={check.busy} onClick={() => void check.decide(`kyc/${t.id}/check`, {})}>Check with Cashfree again</button>
            )}
            {check.error && <p role="alert" className="error">{check.error}</p>}
            {t.otherAccounts > 0 && <p className="error">This PAN was sent from {t.otherAccounts === 1 ? 'another account' : `${t.otherAccounts} other accounts`} before.</p>}
            <p className="soft">PANs that Income Tax records show as invalid are turned down automatically. Check that the number, name and date of birth match the card, and that the photo on the card is the person in their verified photos. The card photo is deleted once you decide.</p>
            <Thumbs photos={t.person.photos} />
            <Verdict reasons={KYC_REJECT_REASONS} busy={d.busy} approveText="Details match, approve KYC" onDecide={(b) => void d.decide(`kyc/${t.id}`, b)} />
          </div>
        </article>
      ))}</div></>
  );
}
