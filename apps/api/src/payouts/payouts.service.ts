import { createHmac } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { fail, lock, PrismaService, safeEqual } from '../common';
import { config } from '../config';
import { RealtimeGateway } from '../realtime.gateway';
import { dropUnneededPan } from '../tds/tds';

const API = 'https://api.razorpay.com/v1';
const keyId = () => config.RAZORPAYX_KEY_ID ?? config.RAZORPAY_KEY_ID;
const keySecret = () => config.RAZORPAYX_KEY_SECRET ?? config.RAZORPAY_KEY_SECRET;
/** RazorpayX payout statuses that mean the money did not arrive (or came back). */
const FAILED = new Set(['reversed', 'failed', 'rejected', 'cancelled']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The part of a RazorpayX payout this server reads. */
export interface XPayout {
  id?: string; status?: string; utr?: string | null; reference_id?: string | null;
  failure_reason?: string | null; status_details?: { description?: string | null; reason?: string | null } | null;
}

/**
 * Pays call earnings by UPI through RazorpayX.
 *
 * A payout moves REQUESTED -> SENDING exactly once (guarded update), then is created at RazorpayX
 * with our payout id as the X-Payout-Idempotency key, so a retry after a timeout can never pay
 * twice. RazorpayX's answer, its webhooks and a reconcile pass every few minutes all go through
 * `apply`, which only moves forward: SENDING -> PAID, or SENDING/PAID -> FAILED (a reversal),
 * giving the amount back to the person's earnings once.
 */
@Injectable()
export class PayoutsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Payouts');
  private timer?: NodeJS.Timeout;
  constructor(private readonly db: PrismaService, private readonly realtime: RealtimeGateway) {}

  enabled() { return !!(config.RAZORPAYX_ACCOUNT_NUMBER && keyId() && keySecret()); }

  onModuleInit() {
    // Tests call reconcile() themselves.
    if (config.NODE_ENV !== 'test') this.timer = setInterval(() => void this.reconcile().catch((e: Error) => this.log.error(`Reconcile failed: ${e.message}`)), 5 * 60_000);
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private xfetch(path: string, init: RequestInit = {}) {
    return fetch(`${API}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${keyId()}:${keySecret()}`).toString('base64')}`, ...(init.headers as Record<string, string>) },
    });
  }

  /**
   * Right after someone asks: sends it now if the rules allow, otherwise it waits for review.
   * A person's first payout is always reviewed, and automatic payouts stop at AUTO_PAYOUT_MAX_INR a day.
   */
  async afterRequest(payoutId: string) {
    if (!this.enabled() || !config.AUTO_PAYOUT_MAX_INR) return;
    const p = await this.db.payout.findUniqueOrThrow({ where: { id: payoutId } });
    if (!(await this.db.payout.count({ where: { userId: p.userId, status: 'PAID' } }))) return;
    const day = await this.db.payout.aggregate({
      where: { userId: p.userId, status: { in: ['SENDING', 'PAID'] }, sentAt: { gte: new Date(Date.now() - 86400_000) } }, _sum: { amountPaise: true, tdsPaise: true },
    });
    const sentToday = (day._sum.amountPaise ?? 0) - (day._sum.tdsPaise ?? 0);
    if (sentToday + p.amountPaise - p.tdsPaise > config.AUTO_PAYOUT_MAX_INR * 100) return;
    await this.send(payoutId, null).catch((e: Error) => this.log.warn(`Automatic payout ${payoutId} not sent: ${e.message}`));
  }

  /** Sends a waiting payout through RazorpayX: automatically, or when an administrator approves it. */
  async send(payoutId: string, adminId: string | null) {
    if (!this.enabled()) throw fail(503, 'PAYOUTS_UNAVAILABLE', 'RazorpayX is not set up');
    const n = await this.db.payout.updateMany({ where: { id: payoutId, status: 'REQUESTED' }, data: { status: 'SENDING', sentAt: new Date(), ...(adminId && { adminId }) } });
    if (!n.count) throw fail(409, 'ALREADY_REVIEWED', 'Someone already handled this');
    await this.submit(payoutId);
  }

  /** Creates the payout at RazorpayX. Safe to repeat: the idempotency key is our payout id. */
  private async submit(payoutId: string) {
    const p = await this.db.payout.findUniqueOrThrow({ where: { id: payoutId } });
    const [u, kyc] = await Promise.all([
      this.db.user.findUnique({ where: { id: p.userId }, include: { profile: true } }),
      this.db.kycCheck.findFirst({ where: { userId: p.userId, status: 'APPROVED' }, orderBy: { createdAt: 'desc' } }),
    ]);
    // The name on their PAN, else the profile's. RazorpayX wants 3 to 50 plain characters; names in Malayalam script fall back to a label.
    const plain = (kyc?.checkName ?? kyc?.name ?? u?.profile?.name ?? '').replace(/[^A-Za-z0-9 .'-]/g, '').trim().slice(0, 50);
    const res = await this.xfetch('/payouts', {
      method: 'POST', headers: { 'X-Payout-Idempotency': p.id },
      body: JSON.stringify({
        account_number: config.RAZORPAYX_ACCOUNT_NUMBER, amount: p.amountPaise - p.tdsPaise, currency: 'INR', mode: 'UPI', purpose: 'payout',
        fund_account: { account_type: 'vpa', vpa: { address: p.upiId }, contact: { name: plain.length >= 3 ? plain : 'Call host', type: 'vendor', reference_id: p.userId } },
        queue_if_low_balance: true, reference_id: p.id, narration: 'Call earnings', notes: { payout_id: p.id, user_id: p.userId, earned_paise: String(p.amountPaise), tds_paise: String(p.tdsPaise) },
      }),
    }).catch(() => null);
    // No answer: we can't know if it was made. Leave it SENDING; reconcile retries with the same key.
    if (!res) return this.log.warn(`RazorpayX did not answer for payout ${p.id}; will retry`);
    const body = (await res.json().catch(() => ({}))) as XPayout & { error?: { description?: string } };
    if (res.ok && body.id) return this.apply(p.id, body);
    // A refusal (such as an invalid UPI ID) is final; rate limits and server errors are retried.
    if (res.status >= 400 && res.status < 500 && res.status !== 409 && res.status !== 429) {
      return this.apply(p.id, { status: 'failed', status_details: { description: body.error?.description ?? 'RazorpayX refused this payout' } });
    }
    this.log.warn(`RazorpayX answered ${res.status} for payout ${p.id}; will retry`);
  }

  /** Brings our payout in line with RazorpayX's. Only moves forward, whatever order updates arrive in. */
  async apply(payoutId: string, x: XPayout) {
    const userId = await this.db.$transaction(async (tx) => {
      const p = await tx.payout.findUnique({ where: { id: payoutId } });
      if (!p) return null;
      await lock(tx, `plan:${p.userId}`);
      const ids = { ...(x.id && { providerPayoutId: x.id }), ...(x.status && { providerStatus: x.status }) };
      if (x.status === 'processed') {
        const n = await tx.payout.updateMany({ where: { id: payoutId, status: 'SENDING' }, data: { ...ids, status: 'PAID', reference: x.utr ?? x.id ?? null, decidedAt: new Date() } });
        // The UTR can arrive after the payout is processed (payout.updated).
        if (!n.count && x.utr) await tx.payout.updateMany({ where: { id: payoutId, status: 'PAID', providerPayoutId: x.id ?? p.providerPayoutId }, data: { reference: x.utr } });
        return n.count ? p.userId : null;
      }
      if (x.status && FAILED.has(x.status)) {
        const why = x.status_details?.description ?? x.failure_reason ?? (x.status === 'reversed' ? 'The bank sent it back' : 'The payout could not be made');
        const n = await tx.payout.updateMany({ where: { id: payoutId, status: { in: ['SENDING', 'PAID'] } }, data: { ...ids, status: 'FAILED', reference: why.slice(0, 120), decidedAt: new Date() } });
        if (!n.count) return null;
        await tx.user.update({ where: { id: p.userId }, data: { earningsPaise: { increment: p.amountPaise } } });
        await dropUnneededPan(tx, p.userId);
        this.log.warn(`Payout ${payoutId} ${x.status}: ${why}`);
        return p.userId;
      }
      // queued, pending (approval workflow), processing: still on its way.
      await tx.payout.updateMany({ where: { id: payoutId, status: 'SENDING' }, data: ids });
      return null;
    });
    if (userId) this.realtime.toUser(userId, 'account:updated', {});
  }

  /** Payout webhooks from RazorpayX. Signed with HMAC-SHA256 of the raw body. */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const secret = config.RAZORPAYX_WEBHOOK_SECRET;
    if (!secret || !this.enabled()) throw fail(404, 'NOT_FOUND', 'Not found');
    if (!raw || !signature || !safeEqual(signature, createHmac('sha256', secret).update(raw).digest('hex'))) throw fail(400, 'BAD_SIGNATURE', 'Invalid signature');
    let e: { event?: string; payload?: { payout?: { entity?: XPayout } } };
    try { e = JSON.parse(raw.toString('utf8')) as typeof e; } catch { throw fail(400, 'BAD_BODY', 'Invalid body'); }
    const x = e.payload?.payout?.entity;
    if (!e.event?.startsWith('payout.') || !x?.id) return { ok: true };
    // By RazorpayX id, or by our id in reference_id when the create call's answer never reached us.
    const ours = x.reference_id && UUID.test(x.reference_id) ? x.reference_id : null;
    const p = (await this.db.payout.findUnique({ where: { providerPayoutId: x.id } })) ?? (ours ? await this.db.payout.findUnique({ where: { id: ours } }) : null);
    if (!p) { this.log.warn(`Webhook for unknown RazorpayX payout ${x.id}`); return { ok: true }; }
    await this.apply(p.id, x);
    return { ok: true };
  }

  /** Every few minutes: retries payouts RazorpayX never answered for, and asks about ones still on their way. */
  async reconcile() {
    if (!this.enabled()) return;
    const stale = await this.db.payout.findMany({ where: { status: 'SENDING', sentAt: { lt: new Date(Date.now() - 60_000) } }, take: 50 });
    for (const p of stale) {
      if (!p.providerPayoutId) { await this.submit(p.id); continue; }
      const res = await this.xfetch(`/payouts/${p.providerPayoutId}`).catch(() => null);
      if (res?.ok) await this.apply(p.id, (await res.json()) as XPayout);
    }
  }
}
