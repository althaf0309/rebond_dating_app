import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BOOST_SKUS, BOUQUET_SKUS, PAID_PLANS, PaidPlan, PLANS, SKUS, skuOf, Term, TERM_IDS, TERMS } from '@app/shared';
import { useMe, usePrice } from '../lib/data';
import { Key, useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { Button, Card, Loading, Page, row, Txt } from '../ui/kit';
import { useCheckout } from '../ui/Checkout';

const RANK_KEYS: Key[] = ['fRank1', 'fRank2', 'fRank3', 'fRank4'];

/** What a plan gives, built from the shared plan table so the list never drifts from the server. */
function features(plan: PaidPlan): { key: Key; n?: number }[] {
  const p = PLANS[plan];
  return [
    p.likesPerDay === null ? { key: 'fLikesAll' } : { key: 'fLikes', n: p.likesPerDay },
    p.notesPerDay === null ? { key: 'fNotesAll' } : { key: 'fNotes', n: p.notesPerDay },
    { key: 'fSeeLikes' },
    { key: RANK_KEYS[p.rank - 1] },
    { key: 'fBoosts', n: p.weeklyBoosts },
    { key: 'fFilters' },
    { key: 'fUndo' },
    { key: 'fStandouts', n: p.standouts },
  ];
}

function Segment<T extends string | number>({ options, value, onChange, label }: { options: readonly { id: T; text: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const c = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[row, { gap: 6, padding: 4, borderRadius: 26, backgroundColor: c.raised }]}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={String(o.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.id)}
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 4, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.sky : 'transparent' }}>
            <Txt kind="strong" numberOfLines={1} adjustsFontSizeToFit color={on ? c.onSky : c.text} style={{ fontSize: 15 }}>{o.text}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Plans({ route }: ScreenProps<'Plans'>) {
  const { t, lang } = useI18n(), c = useTheme(), { data: me } = useMe(), checkout = useCheckout(), priceOf = usePrice();
  const current = me && me.plan !== 'FREE' ? me.plan : null;
  const [plan, setPlan] = useState<PaidPlan>(route.params?.plan ?? current ?? 'STANDARD');
  const [term, setTerm] = useState<Term>('1M');
  if (!me) return <Loading />;
  const sku = skuOf(plan, term), price = priceOf(sku), name = PLANS[plan].name, termText = TERMS[term][lang];
  const months = TERMS[term].months;
  const cta = current === plan ? t('keepPlan', { plan: name }) : current ? t('moveTo', { plan: name }) : t('getPlan', { plan: name });
  const until = me.planExpiresAt && new Date(me.planExpiresAt).toLocaleDateString(lang === 'ml' ? 'ml-IN' : 'en-IN', { day: 'numeric', month: 'long' });
  const packs = [...BOOST_SKUS, ...BOUQUET_SKUS];
  return (
    <Page top={false}>
      {current && <View style={{ backgroundColor: c.raised, borderRadius: 20, padding: 16 }}>
        <Txt kind="strong">{t('onPlan', { plan: PLANS[current].name })}</Txt>{until && <Txt kind="small">{t('activeUntil', { date: until })}</Txt>}
      </View>}
      <Segment label={t('plans')} value={plan} onChange={setPlan} options={PAID_PLANS.map((p) => ({ id: p, text: PLANS[p].name }))} />
      <Card style={{ padding: 20, gap: 14 }}>
        <Txt kind="display">{name}</Txt>
        {features(plan).map((f) => (
          <View key={f.key} style={[row, { gap: 10 }]}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={17} color={c.onSky} /></View>
            <Txt kind="strong" style={{ flex: 1 }}>{t(f.key, { n: f.n ?? 0 })}</Txt>
          </View>
        ))}
      </Card>
      <Segment label={t('planLength')} value={term} onChange={setTerm} options={TERM_IDS.map((id) => ({ id, text: TERMS[id][lang] }))} />
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Txt kind="display" style={{ fontSize: 40, lineHeight: 48 }}>{months ? t('perMonth', { n: Math.round(price / months) }) : t('perWeek', { n: price })}</Txt>
        {months > 1 && <Txt color={c.soft}>{t('total', { n: price })}</Txt>}
      </View>
      <Button kind="sky" label={cta} busy={checkout.busy} onPress={() => void checkout.buy(sku, `${name}, ${termText}`)} />
      <Txt kind="small" color={c.soft} style={{ textAlign: 'center' }}>{current && current !== plan ? t('planReplaces', { plan: PLANS[current].name }) : t('planNote')}</Txt>

      <View style={{ gap: 10, marginTop: 8 }}>
        <Txt kind="title">{t('extras')}</Txt>
        <Txt color={c.soft}>{t('boostsLeft', { n: me.boosts })}{me.freeBoostsLeft ? `. ${t('freeBoostsLeft', { n: me.freeBoostsLeft })}` : ''}</Txt>
        <Txt color={c.soft} style={{ marginTop: -8 }}>{`${t('bouquets')}: ${me.bouquets}`}</Txt>
        <Card>
          {packs.map((k, i) => {
            const x = SKUS[k], boost = x.kind === 'BOOST', p = priceOf(k);
            const each = Math.round(p / x.count);
            return (
              <Pressable key={k} accessibilityRole="button" disabled={checkout.busy} onPress={() => void checkout.buy(k, `${x.count} ${t(boost ? 'boosts' : 'bouquets').toLowerCase()}`)}
                style={({ pressed }) => [row, { minHeight: 64, paddingHorizontal: 18, borderTopWidth: i ? 1 : 0, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
                <Ionicons name={boost ? 'flash-outline' : 'flower-outline'} size={22} color={c.text} />
                <View style={{ flex: 1 }}>
                  <Txt kind="strong">{t(boost ? 'boosts' : 'bouquets')}</Txt>
                  {x.count > 1 && <Txt kind="small" color={c.soft}>{t('eachPrice', { n: each })}</Txt>}
                </View>
                <Txt style={{ fontFamily: font.medium }}>{t('packOf', { n: x.count, p })}</Txt>
              </Pressable>
            );
          })}
        </Card>
      </View>
      {checkout.sheet}
    </Page>
  );
}
