import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { orderSchema, razorpayVerifySchema } from '@app/shared';
import type { z } from 'zod';
import { Public, Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { PayoutsService } from '../payouts/payouts.service';
import { PaymentsService } from './payments.service';
import { PricesService } from './prices.service';

type Verify = z.output<typeof razorpayVerifySchema>;

@Controller('payments/orders')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Post() start(@Who() w: Identity, @Body(new Zod(orderSchema)) b: z.output<typeof orderSchema>) { return this.payments.start(w.userId, b.sku, b.expectedInr); }
  @Get(':id') state(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.payments.state(w.userId, id); }
  @Post(':id/razorpay') @HttpCode(200) verify(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(razorpayVerifySchema)) b: Verify) {
    return this.payments.verifyRazorpay(w.userId, id, b);
  }
  @Post(':id/test') @HttpCode(200) test(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.payments.testPay(w.userId, id); }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Pages and callbacks with no signed-in session: the phone checkout page and Razorpay's webhook. */
@Controller('payments')
export class PaymentsPublicController {
  constructor(private readonly payments: PaymentsService, private readonly payouts: PayoutsService, private readonly prices: PricesService) {}

  /** Live prices in rupees, for the app to show. Needs a signed-in session like the rest of the app. */
  @Get('prices') list() { return this.prices.all(); }

  /** Runs Razorpay Checkout in the phone's browser, then sends the person back to the app. */
  @Public() @Get('checkout/:id')
  async page(@Param('id', ParseUUIDPipe) id: string, @Query('exp') exp: unknown, @Query('sig') sig: unknown, @Query('r') r: unknown, @Res() res: Response) {
    const ret = this.payments.returnUrl(String(r ?? ''));
    const o = await this.payments.checkout(id, String(exp ?? ''), String(sig ?? ''));
    const q = `exp=${encodeURIComponent(String(exp))}&sig=${encodeURIComponent(String(sig))}`;
    const data = JSON.stringify({ ...o, orderId: id, ret, completeUrl: `/api/v1/payments/checkout/${id}/complete?${q}` }).replace(/</g, '\\u003c');
    const nonce = randomBytes(16).toString('base64');
    res.set({
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      // Razorpay Checkout loads its own frames, scripts and payment pages from razorpay.com.
      'Content-Security-Policy': [
        "default-src 'self' https://*.razorpay.com", `script-src 'nonce-${nonce}' https://*.razorpay.com`, "style-src 'self' 'unsafe-inline' https://*.razorpay.com",
        "img-src * data:", "frame-src https://*.razorpay.com", "connect-src 'self' https://*.razorpay.com", "form-action 'self' https://*.razorpay.com", "base-uri 'none'",
      ].join('; '),
      // Some banks open Razorpay in a new window that must keep its link to this page.
      'Cross-Origin-Opener-Policy': 'unsafe-none',
    }).send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pay ₹${o.amountInr}</title>
<style>
  body{margin:0;font:17px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0B0D10;background:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
  main{width:100%;max-width:420px;padding:28px;box-sizing:border-box}
  h1{font-size:30px;line-height:1.2;margin:0 0 4px} p{margin:0 0 20px;color:#4A5560}
  button{display:block;width:100%;min-height:54px;border:0;border-radius:27px;font:600 17px system-ui,sans-serif;margin-top:12px;cursor:pointer}
  #pay{background:#9AD3F0;color:#0B0D10} #cancel{background:#fff;color:#0B0D10;border:1.5px solid #D5DEE5}
  button:focus-visible{outline:3px solid #00608F;outline-offset:2px}
</style></head>
<body><main>
  <h1>Pay ₹${o.amountInr.toLocaleString('en-IN')}</h1>
  <p>${esc(o.label)}</p>
  <p id="msg" role="status">Opening Razorpay…</p>
  <button id="pay" type="button">Pay ₹${o.amountInr.toLocaleString('en-IN')}</button>
  <button id="cancel" type="button">Back to the app</button>
</main>
<script type="application/json" id="d">${data}</script>
<script nonce="${nonce}" src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script nonce="${nonce}">
  const d = JSON.parse(document.getElementById('d').textContent), msg = document.getElementById('msg');
  const back = (st) => { location.href = d.ret + (d.ret.includes('?') ? '&' : '?') + 'status=' + st + '&order=' + d.orderId; };
  function pay() {
    if (!window.Razorpay) { msg.textContent = 'Razorpay did not load. Check your connection and tap Pay.'; return; }
    new Razorpay({
      key: d.keyId, order_id: d.rzpOrderId, amount: d.amountInr * 100, currency: 'INR', name: 'Dating App', description: d.label, theme: { color: '#9AD3F0' },
      handler: async (r) => {
        msg.textContent = 'Confirming your payment…';
        try { const res = await fetch(d.completeUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) }); back(res.ok ? 'paid' : 'pending'); }
        catch { back('pending'); }
      },
      modal: { ondismiss: () => { msg.textContent = 'Payment not finished. Tap Pay to try again.'; } },
    }).open();
  }
  document.getElementById('pay').onclick = pay;
  document.getElementById('cancel').onclick = () => back('cancelled');
  if (d.status === 'PAID') back('paid'); else pay();
</script>
</body></html>`);
  }

  @Public() @Post('checkout/:id/complete') @HttpCode(204)
  async complete(@Param('id', ParseUUIDPipe) id: string, @Query('exp') exp: unknown, @Query('sig') sig: unknown, @Body(new Zod(razorpayVerifySchema)) b: Verify) {
    await this.payments.completeCheckout(id, String(exp ?? ''), String(sig ?? ''), b);
  }

  /** Set this URL in Razorpay Dashboard > Webhooks, with events payment.captured and order.paid. */
  @Public() @Post('razorpay/webhook') @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('x-razorpay-signature') sig: string | undefined) {
    return this.payments.webhook(req.rawBody, sig);
  }

  /** Set this URL in RazorpayX Dashboard > Developer Controls > Webhooks, with all payout events. */
  @Public() @Post('razorpayx/webhook') @HttpCode(200)
  payoutWebhook(@Req() req: RawBodyRequest<Request>, @Headers('x-razorpay-signature') sig: string | undefined) {
    return this.payouts.webhook(req.rawBody, sig);
  }
}
