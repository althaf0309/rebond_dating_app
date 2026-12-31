import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { IncomingLike, Me, Pose, VERIFY_POSES, VERIFY_REJECT_REASONS } from '@app/shared';
import { api } from '../lib/api';
import { useIncoming, useMe } from '../lib/data';
import { label, useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { takeSelfie } from '../lib/photo';
import { font, useTheme } from '../lib/theme';
import { Button, IconButton, LoadError, Loading, Notice, Page, row, Txt, useAction, useToast } from '../ui/kit';
import { LikeSheet } from '../ui/LikeSheet';
import { ProfileView, Target } from '../ui/ProfileView';
import { BasicsForm, DobForm, PhotosForm, PreferencesForm, PromptsForm } from './forms';

const FORMS = { dateOfBirth: DobForm, basics: BasicsForm, preferences: PreferencesForm, photos: PhotosForm, prompts: PromptsForm };
const STEPS = ['dateOfBirth', 'basics', 'preferences', 'photos', 'prompts'] as const;

/** Every step saves to the server, so closing the app resumes where the user left off. */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const { t } = useI18n(), { data: me } = useMe();
  const [step, setStep] = useState(() => Math.max(0, STEPS.findIndex((s) => me?.missing.includes(s))));
  if (!me) return <Loading />;
  const Form = FORMS[STEPS[step]];
  return <Form key={step} me={me} submitLabel={t('next')} step={{ n: step + 1, total: STEPS.length }} onDone={() => (step + 1 < STEPS.length ? setStep(step + 1) : onDone())} />;
}

export function Edit({ route, navigation }: ScreenProps<'Edit'>) {
  const { t } = useI18n(), { data: me } = useMe();
  if (!me) return <Loading />;
  const Form = FORMS[route.params.section];
  return <Form me={me} submitLabel={t('save')} onDone={() => navigation.goBack()} />;
}

export function Like({ navigation, route }: ScreenProps<'Like'>) {
  const { t } = useI18n(), c = useTheme(), q = useIncoming(), client = useQueryClient(), { run } = useAction();
  // Holds the person being liked: a live update can drop them from the list while the match message is showing.
  const [liking, setLiking] = useState<{ like: IncomingLike; target: Target } | null>(null);
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const like = liking?.like ?? q.data.likes?.find((l) => l.profile.userId === route.params.userId);
  if (!like) return <Notice icon="heart-outline" title={t('likesEmpty')} />;
  const p = like.profile;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView key={p.userId} contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 96, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View style={{ backgroundColor: c.raised, borderRadius: 20, padding: 18, gap: 4 }}>
          <Txt kind="small" style={{ fontFamily: font.medium }}>{t(like.targetType === 'PHOTO' ? 'likedPhoto' : 'likedPrompt')}</Txt>
          {like.comment && <Txt kind="title" style={{ fontFamily: font.medium }}>{like.comment}</Txt>}
        </View>
        <ProfileView profile={p} onLike={(target) => setLiking({ like, target })} />
      </ScrollView>
      <View style={{ position: 'absolute', left: 16, bottom: 16 }}>
        <IconButton tone="outline" size={60} name="close" label={t('pass')} onPress={() => void run(async () => { await api('POST', '/passes', { userId: p.userId }); await client.invalidateQueries({ queryKey: ['incoming'] }); navigation.goBack(); })} />
      </View>
      <LikeSheet key={`like-${p.userId}`} profile={p} target={liking?.target ?? null} onClose={() => setLiking(null)} onLiked={() => navigation.goBack()} onOpenChat={(roomId) => navigation.replace('Chat', { roomId })} />
    </View>
  );
}

export function Verify() {
  const { t, lang } = useI18n(), c = useTheme(), { data: me } = useMe(), client = useQueryClient(), { busy, run } = useAction(), toast = useToast();
  const [task, setTask] = useState<{ id: string; pose: Pose } | null>(null);
  if (!me) return <Loading />;
  const { status, rejectReason } = me.verification;
  if (status === 'APPROVED') return <Notice icon="checkmark-circle" title={t('verifyDone')} />;
  if (status === 'PENDING') return <Notice icon="time-outline" title={t('statusPending')} body={t('verifyPending')} />;
  const start = () => run(async () => setTask(await api<{ id: string; pose: Pose }>('POST', '/me/verification')));
  const selfie = async () => {
    const ok = await run(async () => {
      const photo = await takeSelfie();
      if (photo === 'denied') toast(t('cameraDenied'));
      else if (photo) client.setQueryData(['me'], await api<Me>('POST', `/me/verification/${task!.id}/selfie`, photo));
    });
    if (!ok) setTask(null); // the pose may have expired, so offer a new one
  };
  return (
    <Page top={false} footer={task ? <Button icon="camera-outline" label={t('verifyCamera')} busy={busy} onPress={() => void selfie()} /> : <Button label={t('verifyStart')} busy={busy} onPress={() => void start()} />}>
      <Txt kind="display">{task ? label(VERIFY_POSES, task.pose, lang) : t('verifyTitle')}</Txt>
      {status === 'REJECTED' && !task && <Txt color={c.danger}>{t('verifyAgain', { reason: label(VERIFY_REJECT_REASONS, rejectReason ?? 'UNCLEAR', lang) })}</Txt>}
      <Txt color={c.soft}>{t('verifyBody')}</Txt>
    </Page>
  );
}

export function Blocked() {
  const { t } = useI18n(), { busy, run } = useAction();
  const q = useQuery({ queryKey: ['blocks'], queryFn: () => api<{ userId: string; name: string | null }[]>('GET', '/blocks') });
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  if (!q.data.length) return <Notice icon="ban-outline" title={t('noBlocked')} />;
  return (
    <Page top={false}>
      {q.data.map((b) => (
        <View key={b.userId} style={row}>
          <Txt style={{ flex: 1 }}>{b.name}</Txt>
          <Button kind="quiet" disabled={busy} label={t('unblock')} onPress={() => void run(async () => { await api('DELETE', `/blocks/${b.userId}`); await q.refetch(); })} />
        </View>
      ))}
    </Page>
  );
}
