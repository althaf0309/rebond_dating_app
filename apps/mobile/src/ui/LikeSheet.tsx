import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DiscoverResult, LIMITS, LikeResult, PublicProfile } from '@app/shared';
import { api } from '../lib/api';
import { useMe } from '../lib/data';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { Routes } from '../lib/nav';
import { useI18n } from '../lib/i18n';
import { Button, Field, Notice, Sheet, SwitchRow, Txt, useAction } from './kit';
import type { Target } from './ProfileView';
import { useBouquetShow } from './Bouquet';
import { View } from 'react-native';

/** Long enough for a sheet's fade to finish before another modal opens. */
const SHEET_FADE_MS = 350;

/** Confirms a like with an optional comment, then celebrates if it was mutual. */
export function LikeSheet({ profile, target, onClose, onLiked, onOpenChat }: {
  profile: PublicProfile; target: Target | null; onClose: () => void; onLiked: () => void; onOpenChat: (roomId: string) => void;
}) {
  const { t } = useI18n(), client = useQueryClient(), { busy, run } = useAction(), me = useMe().data;
  const nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const [comment, setComment] = useState(''), [roomId, setRoomId] = useState<string | null>(null), [bouquet, setBouquet] = useState(false), [playing, setPlaying] = useState(false);
  const owned = me?.bouquets ?? 0, showBouquet = useBouquetShow();
  // null means unlimited; undefined means Discover has not loaded, so the server decides.
  const notesLeft = client.getQueryData<DiscoverResult>(['discover'])?.notesLeft;
  const noNotes = notesLeft === 0;
  const finish = () => { void client.invalidateQueries({ queryKey: ['incoming'] }); onClose(); onLiked(); };
  const send = () => run(async () => {
    const r = await api<LikeResult>('POST', '/likes', { toUserId: profile.userId, ...target, ...(!noNotes && comment.trim() && { comment: comment.trim() }), ...(bouquet && { bouquet }) });
    if (bouquet) void client.invalidateQueries({ queryKey: ['me'] });
    client.setQueryData<DiscoverResult>(['discover'], (d) => d && { ...d, likesLeft: r.likesLeft, notesLeft: r.notesLeft });
    const after = async () => { if (r.roomId) { await client.invalidateQueries({ queryKey: ['rooms'] }); setRoomId(r.roomId); } else finish(); };
    if (!bouquet) return after();
    // A bouquet plays the proposal (drawn as the sender), then carries on: the match, or the next profile.
    // The sheet steps aside first; one modal opening over another that is closing is unreliable.
    setPlaying(true);
    setTimeout(() => showBouquet({ mode: 'sent', name: profile.name, gender: me?.gender ?? 'NONBINARY', onDone: () => void after().then(() => setTimeout(() => setPlaying(false), SHEET_FADE_MS)) }), SHEET_FADE_MS);
  });
  return (
    <Sheet open={!!target && !playing} onClose={roomId ? finish : onClose}>
      {roomId ? (
        <View><Notice inSheet icon="heart" title={t('matchTitle', { name: profile.name })}>
          <Button kind="sky" label={t('openChat')} onPress={() => { finish(); onOpenChat(roomId); }} />
          <Button kind="quiet" label={t('keepLooking')} onPress={finish} />
        </Notice></View>
      ) : (
        <>
          <Txt kind="title">{target && t(target.targetType === 'PHOTO' ? 'likePhoto' : 'likePrompt', { name: profile.name })}</Txt>
          {noNotes ? (
            <View style={{ gap: 6 }}>
              <Txt kind="small">{t('notesUsed')}</Txt>
              <Button kind="plain" icon="create-outline" label={t('moreNotes')} onPress={() => { onClose(); nav.navigate('Plans'); }} />
            </View>
          ) : (
            <Field label={t('addComment')} value={comment} onChangeText={setComment} maxLength={LIMITS.likeComment} multiline
              note={typeof notesLeft === 'number' ? t('notesLeft', { n: notesLeft }) : undefined} />
          )}
          {owned > 0
            ? <View style={{ marginHorizontal: -18 }}><SwitchRow first text={t('sendBouquet')} note={t('bouquetNote', { n: owned })} value={bouquet} onChange={setBouquet} /></View>
            : <Button kind="plain" icon="flower-outline" label={t('getBouquets')} onPress={() => { onClose(); nav.navigate('Plans'); }} />}
          <Button kind="sky" label={bouquet ? t('sendBouquet') : t('sendLike')} icon={bouquet ? 'flower' : 'heart'} busy={busy} onPress={() => void send()} />
          <Button kind="plain" label={t('cancel')} onPress={onClose} />
        </>
      )}
    </Sheet>
  );
}
