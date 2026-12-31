import { useState } from 'react';
import { Platform } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { Me, OrderStart, OrderState, Sku } from '@app/shared';
import { api, API_URL, ApiError } from '../lib/api';
import { usePrice } from '../lib/data';
import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { Button, Sheet, Txt, useAction, useToast } from './kit';

type RazorpayResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (o: Record<string, unknown>) => { open: () => void };

/** Razorpay Checkout for the web app; phones open the API's checkout page in the browser instead. */
function loadRazorpay(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Razorpay did not load')));
    s.onerror = () => reject(new Error('Razorpay did not load'));
    document.body.appendChild(s);
  });
}

/**
 * Buying a plan, boosts, bouquets or Sparks. Returns `buy(sku, label)` and a sheet to render. Without a
 * payment provider (development) the sheet is a clearly marked test checkout.
 */
export function useCheckout(onPaid?: () => void) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), action = useAction(), price = usePrice();
  const [test, setTest] = useState<{ order: OrderStart; label: string } | null>(null);
  const done = (me: Me) => {
    client.setQueryData(['me'], me);
    for (const k of ['incoming', 'discover', 'standouts']) void client.invalidateQueries({ queryKey: [k] });
    toast(t('paid')); onPaid?.();
  };
  const buy = (sku: Sku, label: string) => action.run(async () => {
    // The price on screen goes too: if an owner just changed it, the server refuses and the screen updates.
    const order = await api<OrderStart>('POST', '/payments/orders', { sku, expectedInr: price(sku) }).catch((e: unknown) => {
      if (e instanceof ApiError && e.code === 'PRICE_CHANGED') void client.invalidateQueries({ queryKey: ['prices'] });
      throw e;
    });
    if (order.provider === 'TEST') return setTest({ order, label });
    if (!order.razorpay) return toast(t('payFailed'));
    if (Platform.OS !== 'web') return payInBrowser(order);
    const Razorpay = await loadRazorpay();
    new Razorpay({
      key: order.razorpay.keyId, order_id: order.razorpay.orderId, amount: order.amountInr * 100, currency: 'INR', description: label,
      theme: { color: c.sky },
      handler: (r: RazorpayResponse) => void action.run(async () => done(await api<Me>('POST', `/payments/orders/${order.orderId}/razorpay`, r))),
    }).open();
  });

  /**
   * Phones: Razorpay runs on a page from our API, in the system browser, which returns to the app
   * through its link. Whatever the browser says, the server's order status decides; the webhook
   * finishes payments that were still confirming when the person came back.
   */
  const payInBrowser = async (order: OrderStart) => {
    const back = Linking.createURL('paid');
    const res = await WebBrowser.openAuthSessionAsync(`${API_URL}${order.razorpay!.checkoutPath}&r=${encodeURIComponent(back)}`, back);
    const said = res.type === 'success' ? Linking.parse(res.url).queryParams?.status : null;
    if (said === 'cancelled') return;
    // A paid order usually shows at once; give a confirming one a few seconds.
    for (let k = 0; k < (said === 'paid' || said === 'pending' ? 8 : 2); k++) {
      const st = await api<OrderState>('GET', `/payments/orders/${order.orderId}`);
      if (st.status === 'PAID') return done(await api<Me>('GET', '/me'));
      if (st.status === 'FAILED') return toast(t('payFailed'));
      await new Promise((ok) => setTimeout(ok, 1500));
    }
    if (said === 'paid' || said === 'pending') toast(t('payPending'));
  };
  const sheet = (
    <Sheet open={!!test} onClose={() => setTest(null)}>
      <Txt kind="title">{t('payTest')}</Txt>
      <Txt kind="strong">{test?.label}</Txt>
      <Txt color={c.soft}>{t('payTestBody')}</Txt>
      <Button kind="sky" busy={action.busy} label={t('payNow', { n: test?.order.amountInr ?? 0 })}
        onPress={() => void action.run(async () => { done(await api<Me>('POST', `/payments/orders/${test!.order.orderId}/test`)); setTest(null); })} />
      <Button kind="plain" label={t('cancel')} onPress={() => setTest(null)} />
    </Sheet>
  );
  return { buy, sheet, busy: action.busy };
}
