import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PassedProfile, SentLike } from '@app/shared';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { Button, LoadError, Loading, Notice, row, Txt, useAction, useToast } from '../ui/kit';
import { LikeSheet } from '../ui/LikeSheet';
import { ProfileView, type Target } from '../ui/ProfileView';
import { asPerson, PersonRow } from './standouts';

const useSentLikes = () => useQuery({ queryKey: ['likesSent'], queryFn: () => api<SentLike[]>('GET', '/likes/sent') });
const usePassed = () => useQuery({ queryKey: ['passed'], queryFn: () => api<PassedProfile[]>('GET', '/passes') });
const day = (iso: string) => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });

function Badge({ icon, text }: { icon: 'heart' | 'flower'; text: string }) {
  const c = useTheme();
  return (
    <View style={[row, { gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: c.raised }]}>
      <Ionicons name={icon} size={13} color={c.accent} /><Txt kind="small" style={{ fontFamily: font.bold }}>{text}</Txt>
    </View>
  );
}

/** Profile area: the people you liked and the people you passed, newest first. */
export function YourLikes({ navigation, route }: ScreenProps<'YourLikes'>) {
  const { t } = useI18n(), c = useTheme();
  const [tab, setTab] = useState(route.params.tab);
  const liked = useSentLikes(), passed = usePassed(), q = tab === 'liked' ? liked : passed;
  const tabs = [['liked', t('likedTab')], ['passed', t('passedTab')]] as const;
  useEffect(() => { navigation.setOptions({ title: t(tab === 'liked' ? 'yourLikes' : 'yourPasses') }); }, [navigation, tab, t]);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View accessibilityRole="tablist" style={[row, { margin: 16, marginBottom: 4, padding: 4, borderRadius: 18, backgroundColor: c.raised, width: '100%', maxWidth: 528, alignSelf: 'center' }]}>
        {tabs.map(([id, label]) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: tab === id }} onPress={() => setTab(id)}
            style={{ flex: 1, paddingVertical: 10, borderRadius: 14, alignItems: 'center', backgroundColor: tab === id ? c.bg : 'transparent' }}>
            <Txt kind="strong" color={tab === id ? c.text : c.soft}>{label}</Txt>
          </Pressable>
        ))}
      </View>
      {q.isPending ? <Loading /> : !q.data ? <LoadError onRetry={() => void q.refetch()} /> : (
        <ScrollView refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
          contentContainerStyle={{ padding: 16, gap: 4, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          {tab === 'liked'
            ? !liked.data?.length ? <Notice icon="heart-outline" title={t('noLikesSent')} />
              : liked.data.map((l) => (
                <PersonRow key={l.profile.userId} person={asPerson(l.profile)} note={t('likedOn', { date: day(l.at) })}
                  onPress={() => navigation.navigate('SeenProfile', { userId: l.profile.userId, tab: 'liked' })}
                  right={<View style={{ gap: 4, alignItems: 'flex-end' }}>
                    {l.matched && <Badge icon="heart" text={t('matchedBadge')} />}
                    {l.bouquet && <Badge icon="flower" text={t('bouquetBadge')} />}
                  </View>} />
              ))
            : !passed.data?.length ? <Notice icon="close-circle-outline" title={t('noPasses')} />
              : passed.data.map((p) => (
                <PersonRow key={p.profile.userId} person={asPerson(p.profile)} note={t('passedOn', { date: day(p.at) })}
                  onPress={() => navigation.navigate('SeenProfile', { userId: p.profile.userId, tab: 'passed' })}
                  right={<Ionicons name="chevron-forward" size={20} color={c.soft} />} />
              ))}
        </ScrollView>
      )}
    </View>
  );
}

/** One of them, in full. Someone you passed can be liked now, or put back into Discover. */
export function SeenProfile({ navigation, route }: ScreenProps<'SeenProfile'>) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), { busy, run } = useAction();
  const { userId, tab } = route.params;
  const liked = useSentLikes(), passed = usePassed(), q = tab === 'liked' ? liked : passed;
  const [target, setTarget] = useState<Target | null>(null);
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const like = liked.data?.find((l) => l.profile.userId === userId), pass = passed.data?.find((p) => p.profile.userId === userId);
  const p = tab === 'liked' ? like?.profile : pass?.profile;
  if (!p) return <Notice icon="person-outline" title={t('profileGone')} />;
  const refresh = () => { for (const k of ['passed', 'likesSent', 'discover', 'incoming']) void client.invalidateQueries({ queryKey: [k] }); };
  const bringBack = () => void run(async () => {
    await api('DELETE', `/passes/${p.userId}`); refresh(); toast(t('broughtBack', { name: p.name })); navigation.goBack();
  });
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {tab === 'liked' && like && <View style={{ backgroundColor: c.raised, borderRadius: 20, padding: 18, gap: 8 }}>
          <Txt kind="small" style={{ fontFamily: font.medium }}>{t('likedOn', { date: day(like.at) })}</Txt>
          {(like.matched || like.bouquet) && <View style={[row, { gap: 6 }]}>
            {like.matched && <Badge icon="heart" text={t('matchedBadge')} />}{like.bouquet && <Badge icon="flower" text={t('bouquetBadge')} />}
          </View>}
        </View>}
        {tab === 'passed' && <Button kind="quiet" icon="refresh" label={t('bringBack')} busy={busy} onPress={bringBack} />}
        <ProfileView profile={p} onLike={tab === 'passed' ? setTarget : undefined} />
      </ScrollView>
      {tab === 'passed' && <LikeSheet key={`like-${p.userId}`} profile={p} target={target} onClose={() => setTarget(null)}
        onLiked={() => { refresh(); navigation.goBack(); }} onOpenChat={(roomId) => { refresh(); navigation.replace('Chat', { roomId }); }} />}
    </View>
  );
}
