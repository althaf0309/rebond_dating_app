'use client';
import type { ReactNode } from 'react';
import type { AdminSettings } from '@app/shared';
import { useLoad } from '../lib';
import { useAdmin } from '../shell';
import { PriceEditor } from './prices';

const On = ({ ok, yes = 'On', no = 'Not set up' }: { ok: boolean; yes?: string; no?: string }) =>
  ok ? <span className="chip good">✓ {yes}</span> : <span className="chip warn">! {no}</span>;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

function Block({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) {
  return <section className="card"><h2>{title}</h2><dl className="facts">{children}</dl>{note && <p className="soft small">{note}</p>}</section>;
}

export default function Settings() {
  const me = useAdmin(), { data: s, error, load } = useLoad<AdminSettings>('settings');
  return (
    <>
      <div className="head"><div><h1>Settings</h1><p className="soft">How the server is set up. Keys are never shown here. They are set in apps/api/.env on the server; restart the API after changing them.</p></div></div>
      {error && <p role="alert" className="error">{error}</p>}
      {s && <div className="grid">
        <Block title="Sign-in with phone number" note={s.otp === 'dev' ? 'Development mode: the code is shown in the app instead of sent by SMS. Set an SMS provider before launch.' : undefined}>
          <dt>Codes sent by</dt><dd>{s.otp === 'dev' ? <span className="chip warn">! Shown on screen (development)</span> : <span className="chip good">✓ {s.otp}</span>}</dd>
          <dt>Server</dt><dd>{s.environment === 'production' ? 'Production' : s.environment === 'test' ? 'Test' : 'Development'}</dd>
        </Block>
        <Block title="Payments (Razorpay)">
          <dt>Checkout</dt><dd><On ok={s.razorpay} /></dd>
          <dt>Payment confirmations</dt><dd><On ok={s.razorpayWebhook} yes="Webhook on" no="No webhook secret" /></dd>
        </Block>
        <Block title="Payouts (RazorpayX)" note={s.razorpayx ? 'First payouts, and any over the automatic limit, wait for an administrator.' : 'Without RazorpayX, every payout is paid by hand from the Payouts page.'}>
          <dt>Automatic payouts</dt><dd><On ok={s.razorpayx} /></dd>
          <dt>Status updates</dt><dd><On ok={s.razorpayxWebhook} yes="Webhook on" no="No webhook secret" /></dd>
          <dt>Automatic limit</dt><dd>{rupees(s.autoPayoutMaxInr)} a day per person</dd>
          <dt>Smallest payout</dt><dd>{rupees(s.minPayoutInr)}</dd>
        </Block>
        <Block title="PAN checks (Cashfree)" note="Cashfree checks the PAN with the Income Tax Department; the team still approves each KYC.">
          <dt>Checks</dt><dd>{s.cashfree === 'off' ? <span className="chip warn">! Off: reviewed by eye only</span> : <span className="chip good">✓ {s.cashfree === 'production' ? 'Live' : 'Sandbox'}</span>}</dd>
          <dt>Signed requests</dt><dd>{s.cashfreeSigned ? 'Yes' : 'No (IP allow-list only)'}</dd>
        </Block>
        <Block title="TDS on call earnings" note="Confirm the section and rate with your CA.">
          <dt>Section</dt><dd>{s.tds.section}</dd>
          <dt>Rate</dt><dd>{s.tds.ratePct}%</dd>
          <dt>From</dt><dd>{rupees(s.tds.thresholdInr)} paid in a financial year</dd>
          <dt>PAN not linked to Aadhaar</dt><dd>{s.tds.noPanRatePct}%, from the first rupee</dd>
        </Block>
      </div>}

      {s && <PriceEditor rows={s.prices} canEdit={me.role === 'OWNER'} onSaved={load} />}
    </>
  );
}
