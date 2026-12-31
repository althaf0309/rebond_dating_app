import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FILTER_KEYS, LIMITS } from '@app/shared';
import type { DiscoverResult, PublicProfile } from '@app/shared';
import { api } from '../lib/api';
import { useMe } from '../lib/data';
import { Key, useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { Button, IconButton, LoadError, Loading, Notice, row, Txt, useErrorText, useToast } from '../ui/kit';
import { Pressable } from 'react-native';
import { LikeSheet } from '../ui/LikeSheet';
import { ProfileView, Target } from '../ui/ProfileView';
import { SafetySheet } from '../ui/SafetySheet';

const CHIP: Record<(typeof FILTER_KEYS)[number], Key> = {
  intention: 'datingIntention', relationshipType: 'relationshipType', religion: 'religion', languages: 'languages', children: 'children',
  familyPlans: 'familyPlans', education: 'education', politics: 'politics', drinking: 'drinking', smoking: 'smoking',
};

export function Discover() {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), toast = useToast(), errorText = useErrorText();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const q = useQuery({ queryKey: ['discover'], queryFn: () => api<DiscoverResult>('GET', '/discover'), staleTime: 10 * 60_000 });
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState<Target | null>(null), [safety, setSafety] = useState(false);
  const [restored, setRestored] = useState<PublicProfile[]>([]), [undoing, setUndoing] = useState(false);
  const pending = useRef(new Set<Promise<unknown>>()), me = useMe().data;

  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const back = new Set(restored.map((r) => r.userId));
  const left = [...restored, ...q.data.profiles.filter((x) => !back.has(x.userId))].filter((x) => !gone.has(x.userId)), p = left[0];
  /** Brings back the last person you passed on, to the front. */
  const undo = async () => {
    setUndoing(true);
    try {
      await Promise.all(pending.current);
      const r = await api<{ profile: PublicProfile | null }>('POST', '/passes/undo');
      const back = r.profile;
      if (back) { setRestored((list) => [back, ...list.filter((x) => x.userId !== back.userId)]); setGone((g) => { const n = new Set(g); n.delete(back.userId); return n; }); }
    } catch (e) { toast(errorText(e)); } finally { setUndoing(false); }
  };

  /** Moves on at once; when the stack runs out, waits for the server to record every pass before asking for more. */
  const next = async (id: string, work?: Promise<unknown>) => {
    setGone((g) => new Set(g).add(id));
    if (work) {
      const tracked = work.catch((e) => { toast(errorText(e)); setGone((g) => { const n = new Set(g); n.delete(id); return n; }); });
      pending.current.add(tracked);
      void tracked.finally(() => pending.current.delete(tracked));
    }
    if (left.length === 1) { await Promise.all(pending.current); await q.refetch(); }
  };

  if (!p) {
    if (q.isFetching) return <Loading />;
    return (
      <Notice icon="cafe-outline" title={t('emptyTitle')} body={t('emptyBody')}>
        <Button label={t('editPrefs')} onPress={() => nav.navigate('Filters')} />
        <Button kind="quiet" icon="arrow-undo-outline" label={t('undo')} busy={undoing} onPress={() => void undo()} />
        <Button kind="plain" label={t('refresh')} onPress={() => void q.refetch()} />
      </Notice>
    );
  }
  // A chip for each preference, highlighted when it narrows who you see.
  const pref = me?.preferences, km = pref?.maxDistanceKm ?? LIMITS.maxDistanceKm;
  const chips: [string, string, boolean][] = pref ? [
    ['age', t('ageChip', { a: pref.minAge, b: pref.maxAge }), true],
    ['km', km >= LIMITS.maxDistanceKm ? t('allKerala') : t('km', { n: km }), km < LIMITS.maxDistanceKm],
    ['height', t('height'), !!pref.filters.height],
    ...FILTER_KEYS.filter((k) => pref.filters[k]).map((k): [string, string, boolean] => [k, t(CHIP[k]), true]),
    ...(['intention', 'religion', 'drinking'] as const).filter((k) => !pref.filters[k]).map((k): [string, string, boolean] => [k, t(CHIP[k]), false]),
  ] : [];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView key={p.userId} contentContainerStyle={{ padding: 16, paddingTop: i.top + 10, paddingBottom: 104, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={[row, { marginBottom: 14, gap: 8 }]}>
          <IconButton tone="outline" name="options-outline" label={t('filters')} onPress={() => nav.navigate('Filters')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flex: 1 }}>
            {chips.map(([key, text, on]) => (
              <Pressable key={key} accessibilityRole="button" onPress={() => nav.navigate('Filters')}
                style={{ minHeight: 40, borderRadius: 20, borderWidth: 1.5, paddingHorizontal: 14, justifyContent: 'center', borderColor: on ? c.accent : c.edge, backgroundColor: on ? c.raised : c.bg }}>
                <Txt kind="small" style={{ fontFamily: font.medium }} color={c.text}>{text}</Txt>
              </Pressable>
            ))}
          </ScrollView>
        </View>
        {q.data.likesLeft !== null && <Txt kind="small" color={c.soft} style={{ marginBottom: 10 }}>{t('likesLeft', { n: q.data.likesLeft })}</Txt>}
        <ProfileView profile={p} onLike={setTarget} actions={<IconButton name="ellipsis-horizontal" label={t('options')} onPress={() => setSafety(true)} />} />
      </ScrollView>
      <View style={[row, { position: 'absolute', left: 16, bottom: 16, gap: 10 }]}>
        <IconButton tone="outline" size={60} name="close" label={t('pass')} onPress={() => void next(p.userId, api('POST', '/passes', { userId: p.userId }))} />
        <IconButton tone="outline" size={48} name="arrow-undo" label={t('undo')} disabled={undoing} onPress={() => void undo()} />
      </View>
      <LikeSheet key={`like-${p.userId}`} profile={p} target={target} onClose={() => setTarget(null)} onLiked={() => void next(p.userId)} onOpenChat={(roomId) => nav.navigate('Chat', { roomId })} />
      <SafetySheet key={`safety-${p.userId}`} userId={p.userId} open={safety} onClose={() => setSafety(false)} onRemoved={() => void next(p.userId)} />
    </View>
  );
}
