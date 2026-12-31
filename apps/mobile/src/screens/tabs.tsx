import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurredLike, IncomingLike, Me, PublicProfile, SKUS } from '@app/shared';
import { api, mediaUrl } from '../lib/api';
import { useIncoming, useMe, usePrice } from '../lib/data';
import { useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { Button, LoadError, Loading, Notice, row, Txt, useAction } from '../ui/kit';
import { useCheckout } from '../ui/Checkout';

type Nav = NativeStackNavigationProp<Routes>;
const SORTS = ['sortRecent', 'sortType', 'sortActive'] as const;
type Sort = (typeof SORTS)[number];
const sorters: Record<Sort, (a: IncomingLike, b: IncomingLike) => number> = {
  sortRecent: (a, b) => b.createdAt.localeCompare(a.createdAt),
  sortType: (a, b) => b.fit - a.fit,
  // People who hide their last active time go last.
  sortActive: (a, b) => (b.profile.lastActiveAt ?? '').localeCompare(a.profile.lastActiveAt ?? ''),
};
const activeToday = (p: PublicProfile) => !!p.lastActiveAt && Date.now() - Date.parse(p.lastActiveAt) < 24 * 3600_000;

function Heading({ title, note }: { title: string; note?: string }) {
  const c = useTheme();
  return <View style={{ gap: 4 }}><Txt kind="display">{title}</Txt>{note && <Txt color={c.soft}>{note}</Txt>}</View>;
}

function BoostCard() {
  const { t } = useI18n(), c = useTheme(), nav = useNavigation<Nav>(), client = useQueryClient(), { data: me } = useMe(), { busy, run } = useAction(), checkout = useCheckout(), price = usePrice();
  if (!me) return null;
  const active = !!me.boostUntil && Date.parse(me.boostUntil) > Date.now();
  // Free weekly boosts from the plan are used before bought ones.
  const have = me.freeBoostsLeft + me.boosts, starter = SKUS.BOOST_5;
  return (
    <View style={{ gap: 10, padding: 18, borderRadius: 22, backgroundColor: c.raised }}>
      <View style={[row, { gap: 14 }]}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="flash" size={24} color={c.onSky} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt kind="title">{t('boostTitle')}</Txt>
          <Txt kind="small">{active ? t('boostActive', { time: new Date(me.boostUntil!).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }) : t('boostBody')}</Txt>
        </View>
      </View>
      {!active && (have > 0
        ? <Button kind="sky" icon="flash-outline" busy={busy} label={`${t('boostCta')} (${me.freeBoostsLeft ? t('freeBoostsLeft', { n: me.freeBoostsLeft }) : t('boostsLeft', { n: me.boosts })})`}
            onPress={() => void run(async () => { client.setQueryData(['me'], await api<Me>('POST', '/me/boost')); })} />
        : <>
          <Button kind="sky" icon="flash-outline" busy={checkout.busy} label={t('getBoostPack', { n: starter.count, p: price('BOOST_5') })} onPress={() => void checkout.buy('BOOST_5', t('boostCta'))} />
          <Button kind="plain" label={t('morePacks')} onPress={() => nav.navigate('Plans')} />
        </>)}
      {checkout.sheet}
    </View>
  );
}

function LikeTile({ l, onPress }: { l: IncomingLike; onPress: () => void }) {
  const { t } = useI18n(), c = useTheme();
  const p = l.profile, photo = p.photos[0], note = l.comment ?? t(l.targetType === 'PHOTO' ? 'likedPhoto' : 'likedPrompt');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.age}. ${l.bouquet ? t('sentBouquet') + '. ' : ''}${note}`}
      onPress={onPress} style={({ pressed }) => ({ flex: 1, maxWidth: '50%', gap: 8, opacity: pressed ? 0.8 : 1 })}>
      <View style={{ backgroundColor: l.bouquet ? c.sky : c.raised, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, minHeight: 58, justifyContent: 'center', gap: 2 }}>
        {l.bouquet && <View style={[row, { gap: 5 }]}><Ionicons name="rose" size={14} color={c.onSky} /><Txt kind="small" color={c.onSky} style={{ fontFamily: font.bold }}>{t('sentBouquet')}</Txt></View>}
        <Txt kind="small" numberOfLines={2} color={l.bouquet ? c.onSky : c.text} style={{ fontFamily: font.medium }}>{note}</Txt>
      </View>
      <View style={{ aspectRatio: 4 / 5, borderRadius: 18, overflow: 'hidden', backgroundColor: c.raised }}>
        {photo && <Image source={{ uri: mediaUrl(photo.url), cacheKey: photo.id }} style={{ flex: 1 }} contentFit="cover" transition={150} />}
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 10, backgroundColor: '#0B0D1066' }}>
          <View style={[row, { gap: 6 }]}>
            <Txt kind="strong" color="#FFFFFF" numberOfLines={1} style={{ flexShrink: 1 }}>{p.name}, {p.age}</Txt>
            {p.verified && <Ionicons name="checkmark-circle" size={18} color={c.sky} />}
          </View>
          {activeToday(p) && <Txt kind="small" color="#FFFFFF">{t('activeToday')}</Txt>}
        </View>
      </View>
    </Pressable>
  );
}

/** Someone who liked you, for the free plan: a photo the server has already blurred, and nothing else about them. */
function BlurredTile({ l, onPress }: { l: BlurredLike; onPress: () => void }) {
  const { t } = useI18n(), c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('hiddenLike')} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, maxWidth: '50%', aspectRatio: 4 / 5, borderRadius: 18, overflow: 'hidden', backgroundColor: c.raised, opacity: pressed ? 0.8 : 1 })}>
      {l.photoUrl && <Image source={{ uri: mediaUrl(l.photoUrl) }} style={{ flex: 1 }} contentFit="cover" transition={150} />}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: '50%', backgroundColor: '#FFFFFFB3', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="lock-closed" size={18} color={c.onSky} /></View>
        <Txt kind="small" style={{ fontFamily: font.bold }}>{t('likedYou')}</Txt>
      </View>
    </Pressable>
  );
}

/** Everyone waiting on a reply from you, as a grid you can sort. Free accounts see the count and bouquets only. */
export function LikesTab() {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), nav = useNavigation<Nav>(), q = useIncoming();
  const [sort, setSort] = useState<Sort>('sortRecent');
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const { count, likes, locked, blurred } = q.data;
  const hiddenPairs: BlurredLike[][] = [];
  for (let k = 0; k < blurred.length; k += 2) hiddenPairs.push(blurred.slice(k, k + 2));
  const toPlans = () => nav.navigate('Plans', { plan: 'STANDARD' });
  const title = count === 1 ? t('likesYouOne') : t('likesYou', { n: count });
  // Bouquets always come first; the chosen sort orders the rest.
  const sorted = [...(likes ?? [])].sort((a, b) => Number(b.bouquet) - Number(a.bouquet) || sorters[sort](a, b));
  const pairs: IncomingLike[][] = [];
  for (let k = 0; k < sorted.length; k += 2) pairs.push(sorted.slice(k, k + 2));
  return (
    <ScrollView style={{ backgroundColor: c.bg }} refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchedAfterMount} onRefresh={() => void q.refetch()} />}
      contentContainerStyle={{ padding: 16, paddingTop: i.top + 20, gap: 14, paddingBottom: 32, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <Heading title={t('likesYouTitle')} note={count ? title : undefined} />
      <BoostCard />
      {!count && <Notice icon="heart-outline" title={t('likesEmpty')} body={t('likesEmptyBody')} />}
      {!!count && locked && (
        <View style={{ gap: 12, backgroundColor: c.card, borderWidth: 1.5, borderColor: c.line, borderRadius: 20, padding: 18 }}>
          <View style={[row, { gap: 14 }]}>
            <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="heart" size={28} color={c.onSky} /></View>
            <View style={{ flex: 1, gap: 2 }}><Txt kind="title">{title}</Txt><Txt kind="small">{t('likesLocked')}</Txt></View>
            <Ionicons name="lock-closed-outline" size={22} color={c.text} />
          </View>
          <Button kind="sky" label={t('seeWho')} onPress={toPlans} />
        </View>
      )}
      {!locked && !!sorted.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: 'center' }}>
          {SORTS.map((s) => {
            const on = s === sort;
            return (
              <Pressable key={s} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setSort(s)}
                style={{ minHeight: 40, borderRadius: 20, borderWidth: 1.5, paddingHorizontal: 16, justifyContent: 'center', backgroundColor: on ? c.primary : c.bg, borderColor: on ? c.primary : c.edge }}>
                <Txt kind="strong" style={{ fontSize: 15 }} color={on ? c.onPrimary : c.text}>{t(s)}</Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      {hiddenPairs.map((pair) => (
        <View key={pair[0].id} style={{ flexDirection: 'row', gap: 12 }}>
          {pair.map((l) => <BlurredTile key={l.id} l={l} onPress={toPlans} />)}
          {pair.length === 1 && <View style={{ flex: 1 }} />}
        </View>
      ))}
      {pairs.map((pair) => (
        <View key={pair[0].profile.userId} style={{ flexDirection: 'row', gap: 12 }}>
          {pair.map((l) => <LikeTile key={l.profile.userId} l={l} onPress={() => nav.navigate('Like', { userId: l.profile.userId })} />)}
          {pair.length === 1 && <View style={{ flex: 1 }} />}
        </View>
      ))}
    </ScrollView>
  );
}
