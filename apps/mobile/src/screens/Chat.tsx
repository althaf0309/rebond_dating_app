import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Checkin, DATE_IDEAS, LIMITS, Message, Person, ServerEvents, SPARKS_PER_MINUTE, VIDEO_SPARKS_PER_MINUTE } from '@app/shared';
import { api, ApiError, mediaUrl } from '../lib/api';
import { putMessage, updateMessage, useGroups, useMe, useRooms, useSocket, useTalk } from '../lib/data';
import { label, useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { Picked, pickPhotos, takePhoto } from '../lib/photo';
import { font, fontFor, useTheme } from '../lib/theme';
import { canVideo, webLocked } from '../lib/rtc';
import { useSecureScreen } from '../lib/secure';
import { useStartCall } from '../ui/Calls';
import { Button, Chips, Field, IconButton, LoadError, Loading, Notice, row, Sheet, Txt, useAction, useErrorText, useToast } from '../ui/kit';
import { SafetySheet } from '../ui/SafetySheet';

interface Outgoing { clientId: string; body: string; failed: boolean }
type Panel = 'attach' | 'date' | 'call' | 'menu' | 'safety' | 'invite' | null;
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

function VoiceBubble({ m, mine }: { m: Message; mine: boolean }) {
  const { t } = useI18n(), c = useTheme();
  const player = useAudioPlayer(m.mediaUrl ? { uri: mediaUrl(m.mediaUrl) } : null);
  const st = useAudioPlayerStatus(player);
  const total = m.durationMs ?? (st.duration || 0) * 1000, at = (st.currentTime || 0) * 1000;
  const toggle = () => {
    if (st.playing) return player.pause();
    if (st.didJustFinish || (st.duration && st.currentTime >= st.duration - 0.05)) void player.seekTo(0);
    player.play();
  };
  const fg = mine ? c.onSky : c.text;
  return (
    <View style={[row, { gap: 10, minWidth: 190 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={st.playing ? t('pause') : t('play')} onPress={toggle}
        style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: mine ? '#FFFFFF' : c.sky, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={st.playing ? 'pause' : 'play'} size={20} color={c.text} />
      </Pressable>
      <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: mine ? '#FFFFFF88' : c.line }}>
        <View style={{ width: `${total ? Math.min(100, (at / total) * 100) : 0}%`, height: 4, borderRadius: 2, backgroundColor: fg }} />
      </View>
      <Txt kind="small" color={fg} style={{ fontFamily: font.medium }}>{clock(st.playing ? at : total)}</Txt>
    </View>
  );
}

function DateCard({ m, mine, name, roomId }: { m: Message; mine: boolean; name: string; roomId: string }) {
  const { t, lang } = useI18n(), c = useTheme(), client = useQueryClient(), { busy, run } = useAction();
  const d = m.date!;
  const when = new Date(d.at).toLocaleString(lang === 'ml' ? 'ml-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const reply = (accept: boolean) => void run(async () => updateMessage(client, await api<Message>('POST', `/rooms/${roomId}/dates/${m.id}`, { accept })));
  const status = { PENDING: t('datePending'), ACCEPTED: t('dateAccepted'), DECLINED: t('dateDeclined') }[d.status];
  return (
    <View style={{ width: 280, borderRadius: 20, borderWidth: 1.5, borderColor: d.status === 'ACCEPTED' ? c.accent : c.line, backgroundColor: c.card, padding: 16, gap: 8, alignSelf: mine ? 'flex-end' : 'flex-start' }}>
      <View style={[row, { gap: 8 }]}><Ionicons name="calendar-outline" size={18} color={c.accent} /><Txt kind="small" color={c.soft} style={{ fontFamily: font.medium }}>{mine ? t('dateYou') : t('dateThem', { name })}</Txt></View>
      <Txt kind="title">{d.place}</Txt>
      <Txt>{when}</Txt>
      {!mine && d.status === 'PENDING' ? (
        <View style={[row, { gap: 8, marginTop: 4 }]}>
          <Button kind="sky" label={t('acceptDate')} busy={busy} onPress={() => reply(true)} style={{ flex: 1, minHeight: 46 }} />
          <Button kind="quiet" label={t('declineDate')} disabled={busy} onPress={() => reply(false)} style={{ flex: 1, minHeight: 46, paddingHorizontal: 10 }} />
        </View>
      ) : <Txt kind="small" color={d.status === 'ACCEPTED' ? c.accent : c.soft} style={{ fontFamily: font.medium }}>{status}</Txt>}
    </View>
  );
}

function DateSheet({ roomId, name, onClose }: { roomId: string; name: string; onClose: () => void }) {
  const { t, lang } = useI18n(), client = useQueryClient(), { busy, run } = useAction();
  const [idea, setIdea] = useState<string[]>([]), [place, setPlace] = useState('');
  const days = [0, 1, 2, 3, 4, 5, 6].map((n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; });
  const dayOpts = [days[0], days[1], ...days.slice(2).filter((d) => d.getDay() === 6 || d.getDay() === 0)].slice(0, 4).map((d, k) => ({
    id: d.toDateString(), en: k === 0 ? t('today') : k === 1 ? t('tomorrow') : t(d.getDay() === 6 ? 'saturday' : 'sunday'), ml: '',
  })).map((o) => ({ ...o, ml: o.en }));
  const times = [['morning', 10, 0], ['afternoon', 15, 0], ['evening', 17, 0], ['night', 19, 30]] as const;
  const [day, setDay] = useState([dayOpts[1].id]), [time, setTime] = useState<string[]>(['evening']);
  const at = (() => { const d = new Date(day[0]); const tm = times.find((x) => x[0] === time[0])!; d.setHours(tm[1], tm[2], 0, 0); return d; })();
  const where = place.trim() || (idea[0] ? label(DATE_IDEAS, idea[0], lang) : '');
  const ok = !!where && at > new Date();
  const send = () => void run(async () => {
    putMessage(client, await api<Message>('POST', `/rooms/${roomId}/dates`, { clientId: randomUUID(), place: where, at: at.toISOString() }));
    onClose();
  });
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('suggestDate')}</Txt>
      <Txt kind="small">{name}</Txt>
      <Chips label={t('datePlace')} options={DATE_IDEAS} value={idea} onChange={(v) => { setIdea(v); setPlace(''); }} />
      <Field label={t('orPlace')} placeholder="Fort Kochi, Kashi Art Cafe" value={place} onChangeText={setPlace} maxLength={LIMITS.datePlace} />
      <Chips label={t('dateDay')} options={dayOpts} value={day} onChange={setDay} />
      <Chips label={t('dateTime')} options={times.map(([k]) => ({ id: k, en: t(k), ml: t(k) }))} value={time} onChange={setTime} />
      <Button kind="sky" icon="calendar" label={t('dateSend')} busy={busy} disabled={!ok} onPress={send} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function AttachSheet({ roomId, name, dating, onClose, onDate }: { roomId: string; name: string; dating: boolean; onClose: () => void; onDate: () => void }) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), { busy, run } = useAction();
  const [pics, setPics] = useState<Picked[]>([]);
  const add = (p: Picked[] | 'denied') => (p === 'denied' ? toast(t('cameraDenied')) : setPics((x) => [...x, ...p].slice(0, LIMITS.chatPhotos)));
  const send = () => void run(async () => {
    for (const p of pics) {
      const form = new FormData();
      form.append('clientId', randomUUID());
      form.append('photo', p.blob, 'photo.jpg');
      putMessage(client, await api<Message>('POST', `/rooms/${roomId}/photos`, form));
    }
    onClose();
  });
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('sendPhotosTo', { name })}</Txt>
      {!!pics.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {pics.map((p, k) => (
            <View key={p.uri + k} style={{ width: '31%', aspectRatio: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: c.raised }}>
              <Image source={{ uri: p.uri }} style={{ flex: 1 }} contentFit="cover" />
              <View style={{ position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Txt kind="small" color={c.onSky} style={{ fontFamily: font.bold }}>{k + 1}</Txt></View>
            </View>
          ))}
        </View>
      )}
      <View style={[row, { gap: 8 }]}>
        <Button kind="quiet" icon="images-outline" label={t('choosePhotos')} disabled={busy} onPress={() => void pickPhotos(LIMITS.chatPhotos - pics.length).then(add)} style={{ flex: 1, paddingHorizontal: 10 }} />
        <Button kind="quiet" icon="camera-outline" label={t('takePhoto')} disabled={busy} onPress={() => void takePhoto().then(add)} style={{ flex: 1, paddingHorizontal: 10 }} />
      </View>
      {!!pics.length && <Button kind="sky" busy={busy} label={pics.length === 1 ? t('sendOnePhoto') : t('sendNPhotos', { n: pics.length })} onPress={send} />}
      {dating && !pics.length && <Button kind="quiet" icon="calendar-outline" label={t('suggestDate')} onPress={onDate} />}
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

/** Tap the mic to record; tap again to send, or cancel. */
function useVoice(roomId: string) {
  const { t } = useI18n(), client = useQueryClient(), toast = useToast(), errorText = useErrorText();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY), state = useAudioRecorderState(recorder, 250);
  const [on, setOn] = useState(false), [busy, setBusy] = useState(false);
  const start = async () => {
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) return toast(t('micDenied'));
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    await recorder.prepareToRecordAsync();
    recorder.record(); setOn(true);
  };
  const stop = async (send: boolean) => {
    const ms = state.durationMillis;
    await recorder.stop(); setOn(false);
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const uri = recorder.uri;
    if (!send || !uri || ms < 500) return;
    setBusy(true);
    try {
      const blob = Platform.OS === 'web' ? await (await fetch(uri)).blob() : (new File(uri) as unknown as Blob);
      const form = new FormData();
      form.append('clientId', randomUUID());
      form.append('durationMs', String(Math.min(LIMITS.voiceMs, Math.round(ms))));
      form.append('voice', blob, Platform.OS === 'web' ? 'voice.webm' : 'voice.m4a');
      putMessage(client, await api<Message>('POST', `/rooms/${roomId}/voice`, form));
    } catch (e) { toast(errorText(e)); } finally { setBusy(false); }
  };
  useEffect(() => { if (on && state.durationMillis >= LIMITS.voiceMs) void stop(true); });
  return { on, busy, ms: state.durationMillis, start, stop };
}

function CheckinBanner({ roomId, name }: { roomId: string; name: string }) {
  const { t } = useI18n(), c = useTheme(), toast = useToast(), { busy, run } = useAction();
  const q = useQuery({ queryKey: ['checkins', roomId], queryFn: () => api<Checkin[]>('GET', `/rooms/${roomId}/checkins`) });
  const due = q.data?.[0];
  if (!due) return null;
  const answer = (met: boolean) => void run(async () => { await api('POST', `/rooms/${roomId}/checkins/${due.messageId}`, { met }); toast(t('checkinThanks')); await q.refetch(); });
  return (
    <View style={{ margin: 16, marginBottom: 0, padding: 16, gap: 8, borderRadius: 20, backgroundColor: c.raised }}>
      <Txt kind="title">{t('didYouMeet', { name })}</Txt>
      <Txt kind="small" color={c.soft}>{due.place}. {t('checkinNote')}</Txt>
      <View style={[row, { gap: 8 }]}>
        <Button kind="sky" label={t('yesMet')} busy={busy} onPress={() => answer(true)} style={{ flex: 1, minHeight: 46 }} />
        <Button kind="quiet" label={t('notYet')} disabled={busy} onPress={() => answer(false)} style={{ flex: 1, minHeight: 46 }} />
      </View>
    </View>
  );
}

function InviteSheet({ roomId, members, onClose }: { roomId: string; members: string[]; onClose: () => void }) {
  const { t } = useI18n(), client = useQueryClient(), { busy, run } = useAction(), rooms = useRooms();
  const options = (rooms.data ?? []).filter((r) => !members.includes(r.other.userId)).map((r) => ({ id: r.other.userId, en: r.other.name, ml: r.other.name }));
  const [ids, setIds] = useState<string[]>([]);
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('inviteMore')}</Txt>
      {options.length ? <Chips options={options} max={LIMITS.roomMembers} value={ids} onChange={setIds} /> : <Txt>{t('noMatchesToInvite')}</Txt>}
      <Button kind="sky" label={t('inviteMatches')} busy={busy} disabled={!ids.length} onPress={() => void run(async () => {
        await api('POST', `/rooms/${roomId}/invites`, { userIds: ids }); void client.invalidateQueries({ queryKey: ['groups'] }); onClose();
      })} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

/** The production web app has no chat: browsers can't stop screenshots. */
export function Chat(props: ScreenProps<'Chat'>) {
  const { t } = useI18n();
  if (webLocked) return <Notice icon="phone-portrait-outline" title={t('chatsInApp')} body={t('chatsInAppNote')} />;
  return <ChatScreen {...props} />;
}

function ChatScreen({ route, navigation }: ScreenProps<'Chat'>) {
  const { roomId } = route.params;
  const { t, lang } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), client = useQueryClient(), socket = useSocket(), toast = useToast(), errorText = useErrorText();
  const me = useMe().data, rooms = useRooms(), groups = useGroups(), talk = useTalk(), startCall = useStartCall(), action = useAction();
  const room = rooms.data?.find((r) => r.id === roomId), group = groups.data?.rooms.find((r) => r.id === roomId);
  // A private chat from the Calling area: no match, and calls there are paid with Sparks.
  const talkChat = talk.data?.chats.find((r) => r.id === roomId);
  const q = useInfiniteQuery({
    queryKey: ['messages', roomId], initialPageParam: '',
    queryFn: ({ pageParam }) => api<Message[]>('GET', `/rooms/${roomId}/messages${pageParam ? `?before=${pageParam}` : ''}`),
    getNextPageParam: (page) => (page.length === 40 ? page[page.length - 1].id : undefined),
  });
  const [draft, setDraft] = useState(''), [outbox, setOutbox] = useState<Outgoing[]>([]), [typing, setTyping] = useState(false);
  const [panel, setPanel] = useState<Panel>(null), [viewing, setViewing] = useState<string | null>(null);
  const voice = useVoice(roomId);
  // No screenshots or recordings of a chat (iPhone: the others are told when one is taken).
  useSecureScreen(`chat:${roomId}`, () => void api('POST', `/rooms/${roomId}/screenshot`).catch(() => {}));
  const lastTyping = useRef(0);
  const messages = [...new Map((q.data?.pages.flat() ?? []).map((m) => [m.id, m])).values()];
  const myId = me?.userId;
  const people = new Map<string, Person>((group?.members ?? []).map((p) => [p.userId, p]));
  const name = room?.other.name ?? talkChat?.other.name ?? group?.name ?? '';
  const newestTheirs = messages.find((m) => m.senderId !== myId)?.id;
  const closed = !!group?.closedAt;
  const hidden = room?.hidden ?? group?.hidden ?? false;

  useEffect(() => {
    const photo = room?.other.photos[0] ?? talkChat?.other.photo ?? group?.members[0]?.photo;
    navigation.setOptions({
      headerTitle: () => (
        <View style={[row, { gap: 10 }]}>
          {photo ? <Image source={{ uri: mediaUrl(photo.url), cacheKey: photo.id }} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised }} />
            : group && <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people" size={20} color={c.onSky} /></View>}
          <View>
            <Txt kind="title" accessibilityRole="header" numberOfLines={1}>{name}</Txt>
            {group && <Txt kind="small" color={c.soft}>{t('memberCount', { n: group.members.length + 1 })}</Txt>}
          </View>
        </View>
      ),
      headerRight: () => (room || group || talkChat) ? (
        <View style={[row, { gap: 2 }]}>
          {(room || talkChat) && <IconButton name="call-outline" label={t('call')} onPress={() => setPanel('call')} />}
          <IconButton name="ellipsis-horizontal" label={group ? t('roomOptions') : t('options')} onPress={() => setPanel(room || talkChat ? 'safety' : 'menu')} />
        </View>
      ) : null,
    });
  }, [navigation, name, room, group, talkChat, t, c]);
  useEffect(() => {
    if (newestTheirs && !closed) void api('POST', `/rooms/${roomId}/read`).then(() => { for (const k of ['rooms', 'groups', 'talk']) void client.invalidateQueries({ queryKey: [k] }); }).catch(() => {});
  }, [newestTheirs, roomId, client, closed]);
  useEffect(() => {
    if (!socket) return;
    let timer: ReturnType<typeof setTimeout>;
    const onTyping: ServerEvents['typing'] = (e) => { if (e.roomId === roomId) { setTyping(true); clearTimeout(timer); timer = setTimeout(() => setTyping(false), 3500); } };
    const onMessage: ServerEvents['message:new'] = (m) => { if (m.roomId === roomId) setTyping(false); };
    socket.on('typing', onTyping); socket.on('message:new', onMessage);
    return () => { clearTimeout(timer); socket.off('typing', onTyping); socket.off('message:new', onMessage); };
  }, [socket, roomId]);

  if (rooms.isPending || groups.isPending || talk.isPending || q.isPending) return <Loading />;
  if (rooms.data && groups.data && talk.data && !room && !group && !talkChat) return <Notice icon="chatbubble-outline" title={t('chatEnded')} />;
  if ((!room && !group && !talkChat) || !q.data) return <LoadError onRetry={() => { void rooms.refetch(); void groups.refetch(); void talk.refetch(); void q.refetch(); }} />;

  const deliver = async (o: Outgoing) => {
    setOutbox((list) => [...list.filter((x) => x.clientId !== o.clientId), { ...o, failed: false }]);
    try {
      putMessage(client, await api<Message>('POST', `/rooms/${roomId}/messages`, { clientId: o.clientId, body: o.body }));
      setOutbox((list) => list.filter((x) => x.clientId !== o.clientId));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ROOM_NOT_FOUND') { void rooms.refetch(); void groups.refetch(); } else toast(errorText(e));
      setOutbox((list) => list.map((x) => (x.clientId === o.clientId ? { ...x, failed: true } : x)));
    }
  };
  const send = () => { const body = draft.trim(); if (!body) return; setDraft(''); void deliver({ clientId: randomUUID(), body, failed: false }); };
  const onDraft = (v: string) => {
    setDraft(v);
    if (v && Date.now() - lastTyping.current > 2000) { lastTyping.current = Date.now(); socket?.emit('typing', { roomId }); }
  };
  const setHidden = (h: boolean) => void action.run(async () => {
    await api('PATCH', `/rooms/${roomId}`, { hidden: h });
    void client.invalidateQueries({ queryKey: ['rooms'] }); void client.invalidateQueries({ queryKey: ['groups'] });
    setPanel(null); if (h) navigation.goBack();
  });
  const groupAction = (path: string, method: 'POST' | 'DELETE') => void action.run(async () => {
    await api(method, `/rooms/${roomId}/${path}`); void client.invalidateQueries({ queryKey: ['groups'] }); setPanel(null); if (method === 'DELETE') navigation.goBack();
  });

  // The socket can deliver our own message before the POST returns; do not show it twice.
  const arrived = new Set(messages.map((m) => m.clientId));
  type Item = { key: string; m: Message | null; body: string; mine: boolean; out: Outgoing | null; sender: string | null };
  const items: Item[] = [
    ...outbox.filter((o) => !arrived.has(o.clientId)).reverse().map((o) => ({ key: o.clientId, m: null, body: o.body, mine: true, out: o, sender: null })),
    ...messages.map((m, k) => {
      const mine = m.senderId === myId, prev = messages[k + 1];
      return { key: m.clientId, m, body: m.body, mine, out: null, sender: group && !mine && prev?.senderId !== m.senderId ? people.get(m.senderId)?.name ?? '' : null };
    }),
  ];
  const newestMine = messages.find((m) => m.senderId === myId);
  const seenKey = room && newestMine && room.otherReadAt && room.otherReadAt >= newestMine.createdAt ? newestMine.clientId : null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={i.top + 56} style={{ flex: 1, backgroundColor: c.bg }}>
      {room && <CheckinBanner roomId={roomId} name={room.other.name} />}
      <FlatList inverted data={items} keyExtractor={(m) => m.key} onEndReached={() => { if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage(); }}
        contentContainerStyle={{ padding: 16, gap: 7, width: '100%', maxWidth: 560, alignSelf: 'center' }}
        renderItem={({ item: x }) => {
          const m = x.m;
          if (m?.kind === 'DATE') return <DateCard m={m} mine={x.mine} name={room?.other.name ?? ''} roomId={roomId} />;
          const bubble = { backgroundColor: x.mine ? c.sky : c.raised, borderRadius: 20, borderBottomRightRadius: x.mine ? 6 : 20, borderBottomLeftRadius: x.mine ? 20 : 6 };
          return (
            <Pressable disabled={!x.out?.failed && m?.kind !== 'PHOTO'} onPress={() => (m?.kind === 'PHOTO' ? setViewing(m.mediaUrl) : x.out && void deliver(x.out))}
              accessibilityRole={m?.kind === 'PHOTO' ? 'imagebutton' : undefined} accessibilityLabel={m?.kind === 'PHOTO' ? t('photoMsg') : undefined}
              style={{ alignSelf: x.mine ? 'flex-end' : 'flex-start', maxWidth: '80%', gap: 3 }}>
              {x.sender && <Txt kind="small" color={c.soft} style={{ fontFamily: font.medium, marginLeft: 6 }}>{x.sender}</Txt>}
              {m?.kind === 'PHOTO' && m.mediaUrl ? (
                <Image source={{ uri: mediaUrl(m.mediaUrl), cacheKey: m.id }} style={[bubble, { width: 230, height: 290, backgroundColor: c.raised }]} contentFit="cover" transition={150} />
              ) : (
                <View style={[bubble, { paddingHorizontal: 15, paddingVertical: 10, opacity: x.out ? 0.6 : 1 }]}>
                  {m?.kind === 'VOICE' ? <VoiceBubble m={m} mine={x.mine} /> : <Txt color={x.mine ? c.onSky : c.text}>{x.body}</Txt>}
                </View>
              )}
              {(x.out || x.key === seenKey) && <Txt kind="small" color={x.out?.failed ? c.danger : c.soft} style={{ textAlign: 'right' }}>{x.out ? t(x.out.failed ? 'notSent' : 'sending') : t('seen')}</Txt>}
            </Pressable>
          );
        }} />
      <View style={{ paddingHorizontal: 16, paddingBottom: i.bottom + 12, paddingTop: 4, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        {closed ? <Txt color={c.soft} style={{ textAlign: 'center', paddingVertical: 12 }}>{t('closedRead')}</Txt> : <>
          <Txt kind="small" color={c.soft} accessibilityLiveRegion="polite">{voice.on ? t('recording', { t: clock(voice.ms) }) : typing ? t('typing') : ' '}</Txt>
          {voice.on ? (
            <View style={[row, { gap: 8 }]}>
              <IconButton tone="outline" size={52} name="trash-outline" label={t('cancel')} onPress={() => void voice.stop(false)} />
              <View style={[row, { flex: 1, minHeight: 52, borderRadius: 26, backgroundColor: c.raised, paddingHorizontal: 18, gap: 10 }]}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger }} />
                <Txt kind="strong">{clock(voice.ms)}</Txt>
              </View>
              <IconButton tone="sky" size={52} name="send" label={t('stopSend')} onPress={() => void voice.stop(true)} />
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
              <IconButton tone="outline" size={52} name="add" label={t('attach')} onPress={() => setPanel('attach')} />
              <TextInput accessibilityLabel={t('message')} placeholder={t('message')} placeholderTextColor={c.soft} value={draft} onChangeText={onDraft} maxLength={LIMITS.message} multiline
                style={{ flex: 1, minHeight: 52, maxHeight: 140, borderRadius: 26, borderWidth: 1.5, borderColor: c.edge, backgroundColor: c.bg, color: c.text, paddingHorizontal: 18, paddingVertical: 13, fontFamily: fontFor(font.body, lang), fontSize: 16 }} />
              {draft.trim() ? <IconButton tone="sky" size={52} name="send" label={t('send')} onPress={send} />
                : <IconButton tone="sky" size={52} name="mic" label={t('recordVoice')} disabled={voice.busy} onPress={() => void voice.start()} />}
            </View>
          )}
        </>}
      </View>

      {panel === 'attach' && <AttachSheet roomId={roomId} name={name} dating={!!room} onClose={() => setPanel(null)} onDate={() => setPanel('date')} />}
      {panel === 'date' && room && <DateSheet roomId={roomId} name={room.other.name} onClose={() => setPanel(null)} />}
      {panel === 'invite' && group && <InviteSheet roomId={roomId} members={group.members.map((p) => p.userId)} onClose={() => setPanel(null)} />}
      <Sheet open={panel === 'call'} onClose={() => setPanel(null)}>
        <Txt kind="title">{name}</Txt>
        {room?.otherCallsUntil && <Txt color={c.accent}>{t('openUntil', { time: new Date(room.otherCallsUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) })}</Txt>}
        {room && <>
          <Button kind="sky" icon="call" label={t('voiceCall')} onPress={() => { setPanel(null); startCall({ userId: room.other.userId, name: room.other.name, age: room.other.age, photo: room.other.photos[0] ?? null, verified: room.other.verified }, false); }} />
          {canVideo() && <Button kind="quiet" icon="videocam" label={t('videoCall')} onPress={() => { setPanel(null); startCall({ userId: room.other.userId, name: room.other.name, age: room.other.age, photo: room.other.photos[0] ?? null, verified: room.other.verified }, true); }} />}
        </>}
        {talkChat && (talkChat.otherAvailable ? <>
          <Txt kind="small">{t('paidCallNote', { voice: SPARKS_PER_MINUTE, video: VIDEO_SPARKS_PER_MINUTE, n: me?.sparks ?? 0 })}</Txt>
          <Button kind="sky" icon="call" label={t('voiceCall')} onPress={() => { setPanel(null); startCall(talkChat.other, false, true); }} />
          {canVideo() && <Button kind="quiet" icon="videocam" label={t('videoCall')} onPress={() => { setPanel(null); startCall(talkChat.other, true, true); }} />}
        </> : <Txt>{t('notTakingCalls', { name: talkChat.other.name })}</Txt>)}
        <Button kind="plain" label={t('cancel')} onPress={() => setPanel(null)} />
      </Sheet>
      <Sheet open={panel === 'menu'} onClose={() => setPanel(null)}>
        <Txt kind="title">{name}</Txt>
        <Button kind="quiet" icon={hidden ? 'eye-outline' : 'eye-off-outline'} label={hidden ? t('unhideChat') : t('hideChat')} disabled={action.busy} onPress={() => setHidden(!hidden)} />
        {group?.type === 'GROUP' && !closed && <>
          <Button kind="quiet" icon="person-add-outline" label={t('inviteMore')} onPress={() => setPanel('invite')} />
          {group.ownerId === myId && <Button kind="quiet" icon="lock-closed-outline" label={t('closeRoom')} disabled={action.busy} onPress={() => groupAction('close', 'POST')} />}
        </>}
        {group?.type === 'GROUP' && <Button kind="quiet" icon="exit-outline" label={t('leaveRoom')} disabled={action.busy} onPress={() => groupAction('membership', 'DELETE')} />}
        <Button kind="plain" label={t('cancel')} onPress={() => setPanel(null)} />
      </Sheet>
      {room && <SafetySheet matched userId={room.other.userId} open={panel === 'safety'} onClose={() => setPanel(null)} onRemoved={() => navigation.popToTop()}
        extra={<Button kind="quiet" icon={hidden ? 'eye-outline' : 'eye-off-outline'} label={hidden ? t('unhideChat') : t('hideChat')} disabled={action.busy} onPress={() => setHidden(!hidden)} />} />}
      {talkChat && <SafetySheet userId={talkChat.other.userId} open={panel === 'safety'} onClose={() => setPanel(null)} onRemoved={() => navigation.popToTop()} />}
      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <Pressable accessibilityLabel={t('close')} onPress={() => setViewing(null)} style={{ flex: 1, backgroundColor: '#0B0D10EE', alignItems: 'center', justifyContent: 'center' }}>
          {viewing && <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} style={{ width: '100%' }}>
            <Image source={{ uri: mediaUrl(viewing) }} style={{ width: '100%', aspectRatio: 3 / 4 }} contentFit="contain" />
          </ScrollView>}
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}
