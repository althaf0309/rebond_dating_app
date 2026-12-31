import { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CallInfo, Earnings, Me, MIN_PAYOUT_INR, Person, REVENUE_SPLIT, Sku, SKUS, SPARK_SKUS, SPARKS_PER_MINUTE, sparksPerMinute, UPI_ID, VIDEO_SPARKS_PER_MINUTE } from '@app/shared';
import { api, inr, mediaUrl } from '../lib/api';
import { useEarnings, useMe, usePrice, useTalk, useTalkCalls } from '../lib/data';
import { useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { useStartCall } from '../ui/Calls';
import { useCheckout } from '../ui/Checkout';
import { Button, Field, IconButton, ListRow, LoadError, Loading, row, Sheet, SwitchRow, Txt, useAction, useToast } from '../ui/kit';
import { useMessageText } from './Rooms';
import { dayTime, Head, PersonRow } from './standouts';

type Nav = NativeStackNavigationProp<Routes>;
const KYC_STATUS = { NONE: 'statusNone', PENDING: 'statusPending', APPROVED: 'statusApproved', REJECTED: 'statusRejected' } as const;

/** Balance and the three Spark packs. Sparks only pay for calls here; dating plans are bought separately. */
function Wallet({ me }: { me: Me }) {
  const { t } = useI18n(), c = useTheme(), checkout = useCheckout(), price = usePrice();
  const minutes = Math.floor(me.sparks / SPARKS_PER_MINUTE);
  return (
    <View style={{ borderRadius: 26, backgroundColor: c.sky, padding: 20, gap: 16 }}>
      <View style={[row, { gap: 12 }]}>
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles" size={26} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt kind="display" color={c.onSky} style={{ fontSize: 34, lineHeight: 40 }} accessibilityLabel={t('sparksBalance', { n: me.sparks })}>{t('sparksCount', { n: me.sparks })}</Txt>
          <Txt kind="small" color={c.onSky}>{t('sparksMinutes', { n: minutes, voice: SPARKS_PER_MINUTE, video: VIDEO_SPARKS_PER_MINUTE })}</Txt>
        </View>
      </View>
      <View style={[row, { gap: 8 }]}>
        {SPARK_SKUS.map((k) => {
          const x = SKUS[k], mins = x.count / SPARKS_PER_MINUTE, p = price(k);
          return (
            <Pressable key={k} accessibilityRole="button" disabled={checkout.busy} accessibilityLabel={t('buySparksLabel', { n: x.count, m: mins, p })}
              onPress={() => void checkout.buy(k, t('sparksCount', { n: x.count }))}
              style={({ pressed }) => ({ flex: 1, borderRadius: 18, backgroundColor: c.bg, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', gap: 2, opacity: pressed ? 0.75 : 1 })}>
              <Txt kind="title" style={{ fontSize: 20 }}>{x.count}</Txt>
              <Txt kind="small" color={c.soft}>{t('minutes', { n: mins })}</Txt>
              <Txt kind="strong" style={{ marginTop: 6, fontFamily: font.bold }}>₹{p.toLocaleString('en-IN')}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Txt kind="small" color={c.onSky}>{t('sparksNote')}</Txt>
      {checkout.sheet}
    </View>
  );
}

/**
 * The avatar people see of you in the Calling area (never your photos). Drawing it sends the main
 * photo to OpenAI, so it asks first.
 */
function AvatarCard({ me }: { me: Me }) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), { busy, run } = useAction();
  const [asking, setAsking] = useState(false), [removing, setRemoving] = useState(false);
  const a = me.avatar, pending = a.status === 'PENDING';
  const draw = () => void run(async () => { client.setQueryData(['me'], await api<Me>('POST', '/talk/avatar')); setAsking(false); });
  const remove = () => void run(async () => {
    client.setQueryData(['me'], await api<Me>('DELETE', '/talk/avatar'));
    void client.invalidateQueries({ queryKey: ['talk'] }); setRemoving(false); toast(t('avatarDeleted'));
  });
  return (
    <View style={{ gap: 12, padding: 18, borderRadius: 22, borderWidth: 1.5, borderColor: c.line }}>
      <View style={[row, { gap: 14 }]}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: c.raised, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {a.photo ? <Image source={{ uri: mediaUrl(a.photo.url), cacheKey: a.photo.id }} accessibilityLabel={t('avatarTitle')} style={{ width: 72, height: 72 }} />
            : pending ? <ActivityIndicator color={c.accent} /> : <Ionicons name="color-palette-outline" size={30} color={c.accent} />}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt kind="strong">{t('avatarTitle')}</Txt>
          <Txt kind="small" color={a.status === 'FAILED' ? c.danger : c.soft}>{t(pending ? 'avatarPending' : a.status === 'FAILED' ? 'avatarFailed' : 'avatarIntro')}</Txt>
        </View>
      </View>
      {!pending && (a.photo
        ? <View style={[row, { gap: 8 }]}>
          <Button kind="quiet" icon="refresh" label={t('avatarRemake')} onPress={() => setAsking(true)} style={{ flex: 1 }} />
          <Button kind="plain" label={t('avatarRemove')} onPress={() => setRemoving(true)} style={{ flex: 1 }} />
        </View>
        : <Button kind="sky" icon="color-palette-outline" label={a.status === 'FAILED' ? t('retry') : t('avatarMake')} onPress={() => setAsking(true)} />)}
      <Sheet open={asking} onClose={() => setAsking(false)}>
        <Txt kind="title">{t('avatarConsentTitle')}</Txt>
        <Txt>{t('avatarConsent')}</Txt>
        <Button kind="sky" label={t('avatarAgree')} busy={busy} onPress={draw} />
        <Button kind="plain" label={t('cancel')} onPress={() => setAsking(false)} />
      </Sheet>
      <Sheet open={removing} onClose={() => setRemoving(false)}>
        <Txt kind="title">{t('avatarRemove')}</Txt>
        <Txt>{t('avatarRemoveNote')}</Txt>
        <Button kind="sky" label={t('avatarRemove')} busy={busy} onPress={remove} />
        <Button kind="plain" label={t('cancel')} onPress={() => setRemoving(false)} />
      </Sheet>
    </View>
  );
}

/** What the answerer earns a minute, from the cheapest to the dearest Spark pack: "₹1–1.14". */
function earnRange(video: boolean, price: (sku: Sku) => number) {
  const per = SPARK_SKUS.map((k) => (price(k) * 100 * sparksPerMinute(video) * REVENUE_SPLIT.earner) / 100 / SKUS[k].count);
  const lo = Math.floor(Math.min(...per)), hi = Math.floor(Math.max(...per));
  return lo === hi ? inr(lo) : `${inr(lo)}–${inr(hi).slice(1)}`;
}

function WithdrawSheet({ e, onClose }: { e: Earnings; onClose: () => void }) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), { busy, run } = useAction();
  const [upi, setUpi] = useState('');
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('withdraw')}</Txt>
      {e.tds.panInoperative && <Txt color={c.danger}>{t('kycUnlinkedShort', { rate: e.tds.ratePct.toLocaleString('en-IN') })}</Txt>}
      <Txt color={c.text}>{e.tds.nextTdsPaise
        ? t('withdrawTds', { tds: inr(e.tds.nextTdsPaise), rate: e.tds.ratePct.toLocaleString('en-IN'), section: e.tds.section, net: inr(e.availablePaise - e.tds.nextTdsPaise) })
        : t('withdrawNoTds', { limit: inr(e.tds.thresholdPaise) })}</Txt>
      <Field label={t('upiId')} placeholder={t('upiHint')} value={upi} onChangeText={setUpi} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={320} note={t('withdrawNote')} />
      <Button kind="sky" label={t('withdrawAmt', { amt: inr(e.availablePaise) })} busy={busy} disabled={!UPI_ID.test(upi.trim())} onPress={() => void run(async () => {
        client.setQueryData(['earnings'], await api<Earnings>('POST', '/talk/payouts', { upiId: upi.trim() }));
        void client.invalidateQueries({ queryKey: ['me'] }); toast(t('payoutAsked')); onClose();
      })} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

/** For people who take calls: what they have earned, and withdrawing it by UPI. */
function EarningsCard({ kycOk }: { kycOk: boolean }) {
  const { t } = useI18n(), c = useTheme(), q = useEarnings(), nav = useNavigation<Nav>(), price = usePrice();
  const [sheet, setSheet] = useState(false);
  const e = q.data;
  if (!e) return null;
  const latest = e.payouts[0];
  const open = latest?.status === 'REQUESTED' || latest?.status === 'SENDING';
  const canWithdraw = e.availablePaise >= e.minPayoutPaise && !open && kycOk;
  return (
    <View style={{ gap: 10, padding: 18, borderRadius: 22, borderWidth: 1.5, borderColor: c.line }}>
      <View style={[row, { gap: 12 }]}>
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="wallet-outline" size={22} color={c.accent} /></View>
        <View style={{ flex: 1 }}>
          <Txt kind="small" color={c.soft}>{t('earnings')}</Txt>
          <Txt kind="display" style={{ fontSize: 30, lineHeight: 36 }}>{inr(e.availablePaise)}</Txt>
        </View>
      </View>
      <Txt kind="small" color={c.soft}>{t('earnRate', { pct: REVENUE_SPLIT.earner, voice: earnRange(false, price), video: earnRange(true, price) })}</Txt>
      {!!e.totalPaise && <Txt kind="small" color={c.soft}>{t('earnedTotal', { amt: inr(e.totalPaise) })}</Txt>}
      {latest && <Txt kind="small" color={latest.status === 'REJECTED' || latest.status === 'FAILED' ? c.danger : c.text}>{
        open ? t('payoutOnWay', { amt: inr(latest.netPaise), upi: latest.upiId })
          : latest.status === 'PAID' ? t('payoutPaid', { amt: inr(latest.netPaise), upi: latest.upiId, ref: latest.reference ?? '' })
            : t(latest.status === 'FAILED' ? 'payoutFailed' : 'payoutRejected', { amt: inr(latest.amountPaise), ref: latest.reference ?? '' })}</Txt>}
      {latest && (open || latest.status === 'PAID') && !!latest.tdsPaise && <Txt kind="small" color={c.soft}>{t('payoutTds', { tds: inr(latest.tdsPaise), gross: inr(latest.amountPaise) })}</Txt>}
      {e.tds.panInoperative && <Pressable accessibilityRole="link" onPress={() => nav.navigate('Kyc')}><Txt kind="small" color={c.danger} style={{ fontFamily: font.bold }}>{t('kycUnlinkedShort', { rate: e.tds.ratePct.toLocaleString('en-IN') })}</Txt></Pressable>}
      {!!e.tds.yearTdsPaise && <Txt kind="small" color={c.soft}>{t('tdsYear', { year: e.tds.year, amt: inr(e.tds.yearTdsPaise) })}</Txt>}
      <Button kind={canWithdraw ? 'sky' : 'quiet'} icon="arrow-down-circle-outline" label={t('withdraw')} disabled={!canWithdraw} onPress={() => setSheet(true)} />
      {e.availablePaise < e.minPayoutPaise ? <Txt kind="small" color={c.soft}>{t('withdrawFrom', { amt: inr(MIN_PAYOUT_INR * 100) })}</Txt>
        : !kycOk && <Pressable accessibilityRole="link" onPress={() => nav.navigate('Kyc')}><Txt kind="small" color={c.accent} style={{ fontFamily: font.bold }}>{t('withdrawKyc')}</Txt></Pressable>}
      {sheet && <WithdrawSheet e={e} onClose={() => setSheet(false)} />}
    </View>
  );
}

/** The Calling area: paid calls and private chat with people who choose to take calls. No match needed, and kept apart from dating. */
export function Talk() {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), nav = useNavigation<Nav>(), client = useQueryClient(), toast = useToast();
  const me = useMe().data, talk = useTalk(), calls = useTalkCalls(), startCall = useStartCall(), text = useMessageText();
  const avail = useAction(), chat = useAction();
  if (!me || talk.isPending) return <Loading />;
  if (!talk.data) return <LoadError onRetry={() => void talk.refetch()} />;
  const { available, chats } = talk.data;
  const kycOk = me.kyc.status === 'APPROVED', hasAvatar = !!me.avatar.photo;
  const call = (p: Person) => (me.sparks < SPARKS_PER_MINUTE ? toast(t('errNO_SPARKS')) : startCall(p, false, true));
  const openChat = (p: Person) => void chat.run(async () => {
    const r = await api<{ id: string }>('POST', '/talk/chats', { userId: p.userId });
    await client.invalidateQueries({ queryKey: ['talk'] });
    nav.navigate('Chat', { roomId: r.id });
  });
  const setAvailable = (v: boolean) => void avail.run(async () => {
    client.setQueryData(['me'], await api<Me>('PUT', '/talk/availability', { available: v }));
    void client.invalidateQueries({ queryKey: ['talk'] });
  });
  const status = (x: CallInfo): string => {
    if (x.status === 'ANSWERED' && x.answeredAt && x.endedAt) {
      const mins = t('minutes', { n: Math.max(1, Math.ceil((Date.parse(x.endedAt) - Date.parse(x.answeredAt)) / 60000)) });
      return x.outgoing ? t('paidCallLine', { m: mins, n: x.sparks }) : t('earnedLine', { m: mins, amt: inr(x.earnedPaise) });
    }
    return x.status === 'MISSED' ? t('callMissed') : x.status === 'DECLINED' ? t('callDeclined') : t(x.outgoing ? 'outgoing' : 'incomingLabel');
  };
  const refreshing = (talk.isRefetching || calls.isRefetching) && !talk.isFetchedAfterMount;
  return (
    <ScrollView style={{ backgroundColor: c.bg }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { void talk.refetch(); void calls.refetch(); }} />}
      contentContainerStyle={{ padding: 16, paddingTop: i.top + 20, gap: 14, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <View style={{ gap: 4 }}>
        <Txt kind="display">{t('talkTitle')}</Txt>
        <Txt color={c.soft}>{t('talkIntro')}</Txt>
      </View>
      <Wallet me={me} />
      <AvatarCard me={me} />
      <View style={{ borderRadius: 20, borderWidth: 1.5, borderColor: c.line, overflow: 'hidden' }}>
        <SwitchRow first text={t('takeCalls')} note={me.talkAvailable ? t('takeCallsOn', { pct: REVENUE_SPLIT.earner }) : t(!kycOk ? 'takeCallsKyc' : !hasAvatar ? 'takeCallsAvatar' : 'takeCallsOff')}
          value={me.talkAvailable} disabled={avail.busy || ((!kycOk || !hasAvatar) && !me.talkAvailable)} onChange={setAvailable} />
        <ListRow icon="shield-checkmark-outline" text={t(kycOk ? 'kycRowDone' : 'kycRow')} value={t(KYC_STATUS[me.kyc.status])} onPress={() => nav.navigate('Kyc')} />
      </View>
      {(me.talkAvailable || me.earningsPaise > 0) && <EarningsCard kycOk={kycOk} />}

      <Head title={t('takingCalls')} note={t('takingCallsNote', { voice: SPARKS_PER_MINUTE, video: VIDEO_SPARKS_PER_MINUTE })} />
      {!available.length ? <Txt color={c.soft}>{t('nobodyTakingCalls')}</Txt>
        : available.map((p) => (
          <PersonRow key={p.userId} person={p} right={
            <View style={[row, { gap: 8 }]}>
              <IconButton tone="outline" name="chatbubble-outline" label={t('chatWith', { name: p.name })} disabled={chat.busy} onPress={() => openChat(p)} />
              <IconButton tone="sky" name="call" label={t('callName', { name: p.name })} onPress={() => call(p)} />
            </View>
          } />
        ))}

      <Head title={t('talkChats')} />
      {!chats.length ? <Txt color={c.soft}>{t('noTalkChats')}</Txt>
        : chats.map((ch) => (
          <PersonRow key={ch.id} person={ch.other} onPress={() => nav.navigate('Chat', { roomId: ch.id })}
            note={ch.lastMessage ? text(ch.lastMessage) : t('newChat')}
            right={ch.unread ? <View style={{ minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 7, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}>
              <Txt kind="small" color={c.onSky} style={{ fontFamily: font.bold }}>{ch.unread}</Txt></View>
              : <Ionicons name="chevron-forward" size={20} color={c.soft} />} />
        ))}

      <Head title={t('callHistory')} />
      {calls.isPending ? <Loading /> : !calls.data?.length ? <Txt color={c.soft}>{t('noCalls')}</Txt>
        : calls.data.map((x) => (
          <PersonRow key={x.id} person={x.other} note={`${status(x)}. ${dayTime(x.createdAt)}`}
            right={<Ionicons name={x.status === 'MISSED' ? 'call-outline' : x.outgoing ? 'arrow-up-outline' : 'arrow-down-outline'} size={20} color={x.status === 'MISSED' ? c.danger : c.soft} />} />
        ))}
    </ScrollView>
  );
}
