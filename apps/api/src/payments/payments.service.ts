import { createHmac } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { addTerm, PLANS, SKUS, TERMS } from '@app/shared';
import type { OrderStart, OrderState, Sku } from '@app/shared';
import { fail, hmac, lock, PrismaService, RateLimiter, safeEqual } from '../common';
import { config } from '../config';

const createHmacHex = (secret: string, body: Buffer) => createHmac('sha256', secret).update(body).digest('hex');
import { ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { PricesService } from './prices.service';

const razorpayOn = () => !!(config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET);
const HOUR = 3600;
type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
/** The part of a Razorpay webhook body this server reads. */
type RazorpayEvent = { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } } } };

/**
 * Purchases of plans, boosts, bouquets and Sparks. With Razorpay keys set, the web app opens
 * Razorpay Checkout in the page and phones open a checkout page on this API in the browser; the
 * server checks Razorpay's signature before granting anything. The webhook grants payments whose
 * app never came back. Without keys a test checkout is offered, and only outside production.
 */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService, private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter,
    private readonly prices: PricesService,
  ) {}

  /** expectedInr is the price the app showed; a price changed since then is refused rather than charged. */
  async start(userId: string, sku: Sku, expectedInr?: number): Promise<OrderStart> {
    await this.limiter.hit(`order:${userId}`, 20, 3600);
    await this.profiles.requireComplete(userId);
    const price = await this.prices.of(sku);
    if (expectedInr !== undefined && expectedInr !== price) throw fail(409, 'PRICE_CHANGED', `The price is now ₹${price.toLocaleString('en-IN')}. Check it and try again.`);
    if (!razorpayOn() && config.NODE_ENV === 'production') throw fail(503, 'PAYMENTS_UNAVAILABLE', 'Payments are not available right now');
    const order = await this.db.order.create({ data: { userId, sku, amountInr: price, provider: razorpayOn() ? 'RAZORPAY' : 'TEST' } });
    if (!razorpayOn()) return { orderId: order.id, amountInr: price, provider: 'TEST', razorpay: null };

    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64')}` },
      body: JSON.stringify({ amount: price * 100, currency: 'INR', receipt: order.id }),
    }).catch(() => null);
    const body = res?.ok ? (await res.json()) as { id: string } : null;
    if (!body?.id) {
      await this.db.order.update({ where: { id: order.id }, data: { status: 'FAILED' } });
      throw fail(502, 'PAYMENT_FAILED', 'Could not start the payment. Try again.');
    }
    await this.db.order.update({ where: { id: order.id }, data: { providerOrderId: body.id } });
    return { orderId: order.id, amountInr: price, provider: 'RAZORPAY', razorpay: { keyId: config.RAZORPAY_KEY_ID!, orderId: body.id, checkoutPath: this.checkoutPath(order.id) } };
  }

  async state(userId: string, orderId: string): Promise<OrderState> {
    const o = await this.db.order.findFirst({ where: { id: orderId, userId } });
    if (!o) throw fail(404, 'NOT_FOUND', 'Order not found');
    return { id: o.id, sku: o.sku, status: o.status };
  }

  /* ---------- Checkout page for phones ---------- */

  /** The browser has no session, so the page link is signed for this one order and expires. */
  private checkoutPath(orderId: string) {
    const exp = Math.floor(Date.now() / 1000) + 2 * HOUR;
    return `/api/v1/payments/checkout/${orderId}?exp=${exp}&sig=${hmac(config.MEDIA_SECRET, `checkout.${orderId}.${exp}`)}`;
  }
  private checkLink(orderId: string, exp: string, sig: string) {
    if (!(Number(exp) > Date.now() / 1000 && safeEqual(sig, hmac(config.MEDIA_SECRET, `checkout.${orderId}.${exp}`)))) throw fail(403, 'LINK_EXPIRED', 'This payment link has expired. Start again in the app.');
  }
  /** Only the app's own links: an open redirect would let anyone use this page to send people elsewhere. */
  returnUrl(raw: string) {
    let u: URL;
    try { u = new URL(raw); } catch { throw fail(400, 'BAD_RETURN', 'Invalid return link'); }
    const allowed = [`${config.APP_SCHEME}:`, ...(config.NODE_ENV === 'production' ? [] : ['exp:'])];
    if (!allowed.includes(u.protocol)) throw fail(400, 'BAD_RETURN', 'Invalid return link');
    return u.toString();
  }

  /** What the checkout page needs to open Razorpay for this order. */
  async checkout(orderId: string, exp: string, sig: string) {
    this.checkLink(orderId, exp, sig);
    const order = await this.db.order.findUnique({ where: { id: orderId } });
    if (!order || order.provider !== 'RAZORPAY' || !order.providerOrderId || !razorpayOn()) throw fail(404, 'NOT_FOUND', 'Order not found');
    const item = SKUS[order.sku as Sku];
    const label = item.kind === 'PLAN' ? `${PLANS[item.plan].name}, ${TERMS[item.term].en}`
      : `${item.count} ${item.kind === 'SPARKS' ? 'Sparks' : item.kind === 'BOOST' ? 'boosts' : (item.count === 1 ? 'bouquet' : 'bouquets')}`;
    return { status: order.status, keyId: config.RAZORPAY_KEY_ID!, rzpOrderId: order.providerOrderId, amountInr: order.amountInr, label };
  }

  /** The checkout page's success handler: same check as the web app's, with the signed link in place of a session. */
  async completeCheckout(orderId: string, exp: string, sig: string, p: RazorpayResult) {
    this.checkLink(orderId, exp, sig);
    const order = await this.db.order.findUnique({ where: { id: orderId } });
    if (!order) throw fail(404, 'NOT_FOUND', 'Order not found');
    await this.confirm(order, p);
  }

  /* ---------- Webhook ---------- */

  /**
   * Razorpay calls this for payment.captured and order.paid. It grants payments whose app closed
   * before reporting back. The signature covers the raw body; anything unknown is acknowledged
   * and ignored, so Razorpay does not keep retrying it.
   */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const secret = config.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !razorpayOn()) throw fail(404, 'NOT_FOUND', 'Not found');
    if (!raw || !signature || !safeEqual(signature, createHmacHex(secret, raw))) throw fail(400, 'BAD_SIGNATURE', 'Invalid signature');
    let e: RazorpayEvent;
    try { e = JSON.parse(raw.toString('utf8')) as RazorpayEvent; } catch { throw fail(400, 'BAD_BODY', 'Invalid body'); }
    if (e.event !== 'payment.captured' && e.event !== 'order.paid') return { ok: true };
    const pay = e.payload?.payment?.entity;
    if (!pay?.id || !pay.order_id) return { ok: true };
    const order = await this.db.order.findUnique({ where: { providerOrderId: pay.order_id } });
    if (!order) { this.log.warn(`Webhook for unknown Razorpay order ${pay.order_id}`); return { ok: true }; }
    if (pay.amount !== order.amountInr * 100 || pay.currency !== 'INR') {
      this.log.error(`Webhook amount ${pay.amount} ${pay.currency} does not match order ${order.id} (${order.amountInr * 100} INR); not granted`);
      return { ok: true };
    }
    await this.fulfil(order.id, pay.id);
    return { ok: true };
  }

  /** Razorpay Checkout's success handler sends these; the signature proves Razorpay took the money. */
  async verifyRazorpay(userId: string, orderId: string, p: RazorpayResult) {
    const order = await this.db.order.findFirst({ where: { id: orderId, userId } });
    if (!order) throw fail(404, 'NOT_FOUND', 'Order not found');
    await this.confirm(order, p);
    return this.profiles.me(userId);
  }

  /** The signature proves Razorpay took this payment for this order, whose amount the server set. */
  private async confirm(order: { id: string; provider: string; providerOrderId: string | null }, p: RazorpayResult) {
    if (order.provider !== 'RAZORPAY' || order.providerOrderId !== p.razorpay_order_id || !razorpayOn()) throw fail(404, 'NOT_FOUND', 'Order not found');
    if (!safeEqual(p.razorpay_signature, hmac(config.RAZORPAY_KEY_SECRET!, `${p.razorpay_order_id}|${p.razorpay_payment_id}`))) {
      throw fail(400, 'PAYMENT_INVALID', 'We could not confirm this payment');
    }
    await this.fulfil(order.id, p.razorpay_payment_id);
  }

  async testPay(userId: string, orderId: string) {
    if (config.NODE_ENV === 'production') throw fail(404, 'NOT_FOUND', 'Order not found');
    const order = await this.db.order.findFirst({ where: { id: orderId, userId, provider: 'TEST' } });
    if (!order) throw fail(404, 'NOT_FOUND', 'Order not found');
    await this.fulfil(order.id, `test_${order.id}`);
    return this.profiles.me(userId);
  }

  /** Grants what was bought, once: only the request that moves the order to PAID applies it. */
  private async fulfil(orderId: string, paymentId: string) {
    const userId = await this.db.$transaction(async (tx) => {
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      await lock(tx, `plan:${order.userId}`);
      const n = await tx.order.updateMany({ where: { id: orderId, status: 'CREATED' }, data: { status: 'PAID', paidAt: new Date(), providerPaymentId: paymentId } });
      if (!n.count) return null;
      const item = SKUS[order.sku as Sku];
      if (item.kind === 'BOOST') await tx.user.update({ where: { id: order.userId }, data: { boosts: { increment: item.count } } });
      else if (item.kind === 'BOUQUET') await tx.user.update({ where: { id: order.userId }, data: { bouquets: { increment: item.count } } });
      else if (item.kind === 'SPARKS') await tx.user.update({ where: { id: order.userId }, data: { sparks: { increment: item.count }, sparkPaise: { increment: order.amountInr * 100 } } });
      else {
        // Buying the plan you have extends it; changing plan starts the new one today.
        const u = await tx.user.findUniqueOrThrow({ where: { id: order.userId } });
        const from = u.plan === item.plan && u.planExpiresAt && u.planExpiresAt > new Date() ? u.planExpiresAt : new Date();
        const until = addTerm(from, item.term);
        await tx.user.update({ where: { id: order.userId }, data: { plan: item.plan, planExpiresAt: until } });
      }
      return order.userId;
    });
    if (userId) this.realtime.toUser(userId, 'account:updated', {});
  }
}
