import { ReactNode, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CallInfo, DuoCard, DuoCode, DuoLikeResult, DuoSummary, LIMITS, Me, Person, Photo, PROMPTS, PublicProfile } from '@app/shared';
import { api, mediaUrl } from '../lib/api';
import { useCalls, useDuos, useGroups, useMe, useRooms, useStandouts } from '../lib/data';
import { Key, label, useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { useStartCall } from '../ui/Calls';
import { Button, Card, Chips, Field, LikeButton, LoadError, Loading, Notice, row, Sheet, Txt, useAction, useToast } from '../ui/kit';
import { LikeSheet } from '../ui/LikeSheet';
import type { Target } from '../ui/ProfileView';

type Nav = NativeStackNavigationProp<Routes>;
const SECTIONS = [['for', 'segFor'], ['duo', 'segDuo'], ['calls', 'segCalls'], ['rooms', 'segRooms']] as const;
type SectionId = (typeof SECTIONS)[number][0];
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const dayTime = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
export const asPerson = (p: PublicProfile): Person => ({ userId: p.userId, name: p.name, age: p.age, photo: p.photos[0] ?? null, verified: p.verified });

export function Avatar({ photo, size = 52, ring }: { photo: Photo | null | undefined; size?: number; ring?: boolean }) {
  const c = useTheme();
  return <Image source={photo ? { uri: mediaUrl(photo.url), cacheKey: photo.id } : undefined}
    style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.raised, borderWidth: ring ? 3 : 0, borderColor: c.bg }} />;
}

export function Head({ title, note, action }: { title: string; note?: string; action?: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[row, { marginTop: 8 }]}>
      <View style={{ flex: 1, gap: 2 }}><Txt kind="title" accessibilityRole="header">{title}</Txt>{note && <Txt kind="small" color={c.soft}>{note}</Txt>}</View>
      {action}
    </View>
  );
}

export function PersonRow({ person, note, right, onPress }: { person: Person; note?: string; right?: ReactNode; onPress?: () => void }) {
  const c = useTheme();
  const body = <>
      <Avatar photo={person.photo} />
      <View style={{ flex: 1 }}>
        <View style={[row, { gap: 6 }]}><Txt kind="strong" style={{ fontSize: 17 }} numberOfLines={1}>{person.name}{person.age ? `, ${person.age}` : ''}</Txt>{person.verified && <Ionicons name="checkmark-circle" size={17} color={c.accent} />}</View>
        {note && <Txt kind="small" color={c.soft} numberOfLines={1}>{note}</Txt>}
      </View>
      {right}
  </>;
  // A disabled Pressable would also disable the buttons inside it, so rows without an action are plain views.
  if (!onPress) return <View style={[row, { gap: 14, paddingVertical: 8 }]}>{body}</View>;
  return <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [row, { gap: 14, paddingVertical: 8, opacity: pressed ? 0.7 : 1 }]}>{body}</Pressable>;
}

/* ---------- For you ---------- */

function ForYou() {
  const { t, lang } = useI18n(), c = useTheme(), nav = useNavigation<Nav>(), q = useStandouts(), client = useQueryClient();
  const [liking, setLiking] = useState<{ profile: PublicProfile; target: Target } | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const people = q.data.profiles.filter((p) => !gone.has(p.userId));
  return (
    <>
      <Txt color={c.soft}>{t('standoutsNote')}</Txt>
      {!people.length && <Notice icon="star-outline" title={t('standoutsEmpty')} body={t('standoutsEmptyBody')} />}
      {people.map((p) => {
        const photo = p.photos[0], prompt = p.prompts[0];
        return (
          <View key={p.userId} style={{ gap: 10 }}>
            <View style={{ aspectRatio: 4 / 5, borderRadius: 20, overflow: 'hidden', backgroundColor: c.raised }}>
              {photo && <Image source={{ uri: mediaUrl(photo.url), cacheKey: photo.id }} accessibilityLabel={p.name} style={{ flex: 1 }} contentFit="cover" transition={150} />}
              <View style={{ position: 'absolute', left: 14, bottom: 14, right: 90 }}>
                <View style={[row, { gap: 6, alignSelf: 'flex-start', backgroundColor: '#FFFFFF', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 4 }]}>
                  <Txt kind="strong" numberOfLines={1}>{p.name}, {p.age}</Txt>
                  {p.verified && <Ionicons name="checkmark-circle" size={18} color={c.accent} />}
                </View>
              </View>
              {photo && <View style={{ position: 'absolute', right: 14, bottom: 14 }}><LikeButton onPhoto label={t('likePhoto', { name: p.name })} onPress={() => setLiking({ profile: p, target: { targetType: 'PHOTO', targetId: photo.id } })} /></View>}
            </View>
            {prompt && (
              <Card style={{ padding: 18, gap: 8 }}>
                <Txt kind="small" color={c.soft} style={{ fontFamily: font.medium }}>{label(PROMPTS, prompt.promptId, lang)}</Txt>
                <View style={[row, { alignItems: 'flex-end' }]}>
                  <Txt kind="title" style={{ flex: 1, fontFamily: font.answer }}>{prompt.answer}</Txt>
                  <LikeButton label={t('likePrompt', { name: p.name })} onPress={() => setLiking({ profile: p, target: { targetType: 'PROMPT', targetId: prompt.id } })} />
                </View>
              </Card>
            )}
          </View>
        );
      })}
      {liking && (
        <LikeSheet key={liking.profile.userId} profile={liking.profile} target={liking.target} onClose={() => setLiking(null)}
          onLiked={() => { setGone((g) => new Set(g).add(liking.profile.userId)); void client.invalidateQueries({ queryKey: ['discover'] }); }}
          onOpenChat={(roomId) => nav.navigate('Chat', { roomId })} />
      )}
    </>
  );
}

/* ---------- Duo ---------- */

function CodeSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), toast = useToast(), mine = useAction(), join = useAction();
  const [code, setCode] = useState<DuoCode | null>(null), [friend, setFriend] = useState('');
  const share = async (v: string) => {
    try {
      if (Platform.OS === 'web' && !navigator.share) { await navigator.clipboard.writeText(v); toast(t('copied')); return; }
      await Share.share({ message: t('shareCodeText', { code: v }) });
    } catch { /* closed the share sheet */ }
  };
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('connectCode')}</Txt>
      <View style={{ gap: 8, padding: 16, borderRadius: 20, backgroundColor: c.raised }}>
        <Txt kind="small" color={c.soft} style={{ fontFamily: font.medium }}>{t('yourCode')}</Txt>
        {code ? <>
          <Txt selectable style={{ fontFamily: font.bold, fontSize: 34, lineHeight: 42, letterSpacing: 6 }}>{code.code}</Txt>
          <Txt kind="small">{t('codeNote')}</Txt>
          <Button kind="sky" icon="share-outline" label={t('shareCode')} onPress={() => void share(code.code)} />
        </> : <Button kind="sky" label={t('getCode')} busy={mine.busy} onPress={() => void mine.run(async () => setCode(await api<DuoCode>('POST', '/duos/code')))} />}
      </View>
      <Field label={t('friendCode')} placeholder="K7P2QX" autoCapitalize="characters" maxLength={6} value={friend} onChangeText={(v) => setFriend(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
      <Button kind="quiet" label={t('teamUp')} busy={join.busy} disabled={friend.length !== 6} onPress={() => void join.run(async () => {
        await api('POST', '/duos/join', { code: friend }); void client.invalidateQueries({ queryKey: ['duos'] }); toast(t('duoJoined')); onClose();
      })} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function DuoEdit({ duo, onClose }: { duo: DuoSummary; onClose: () => void }) {
  const { t } = useI18n(), client = useQueryClient(), save = useAction(), leave = useAction();
  const [line, setLine] = useState(duo.line);
  const done = () => { void client.invalidateQueries({ queryKey: ['duos'] }); onClose(); };
  return (
    <Sheet open onClose={onClose}>
      <PersonRow person={duo.partner} />
      <Field label={t('duoLine')} placeholder={t('duoLineHint')} value={line} onChangeText={setLine} maxLength={LIMITS.duoLine} multiline />
      <Button kind="sky" label={t('save')} busy={save.busy} onPress={() => void save.run(async () => { await api('PATCH', `/duos/${duo.id}`, { line }); done(); })} />
      <Button kind="quiet" icon="exit-outline" label={t('leaveDuo')} busy={leave.busy} onPress={() => void leave.run(async () => { await api('DELETE', `/duos/${duo.id}`); done(); })} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function DuoTile({ card, me, onLiked }: { card: DuoCard; me: Me; onLiked: (r: DuoLikeResult) => void }) {
  const { t } = useI18n(), c = useTheme(), { busy, run } = useAction();
  const [a, b] = card.members;
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', height: 230 }}>
        {[a, b].map((p) => (
          <View key={p.userId} style={{ flex: 1, backgroundColor: c.raised }}>
            {p.photos[0] && <Image source={{ uri: mediaUrl(p.photos[0].url), cacheKey: p.photos[0].id }} accessibilityLabel={p.name} style={{ flex: 1 }} contentFit="cover" />}
            <View style={{ position: 'absolute', left: 10, bottom: 10, backgroundColor: '#FFFFFF', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3 }}>
              <Txt kind="strong" style={{ fontSize: 15 }}>{p.name}, {p.age}</Txt>
            </View>
          </View>
        ))}
      </View>
      <View style={{ padding: 16, gap: 10 }}>
        {card.likedYou && <View style={[row, { gap: 6 }]}><Ionicons name="heart" size={16} color={c.accent} /><Txt kind="small" color={c.accent} style={{ fontFamily: font.medium }}>{t('duoLikedYou')}</Txt></View>}
        {!!card.line && <Txt kind="title" style={{ fontFamily: font.medium }}>{card.line}</Txt>}
        <Button kind="sky" icon="heart" label={t('likeDuo')} busy={busy} disabled={!me} onPress={() => void run(async () => onLiked(await api<DuoLikeResult>('POST', '/duos/likes', { fromDuoId: card.fromDuoId, toDuoId: card.id })))} />
      </View>
    </Card>
  );
}

function DuoSection({ me }: { me: Me }) {
  const { t } = useI18n(), c = useTheme(), nav = useNavigation<Nav>(), q = useDuos(), client = useQueryClient(), toast = useToast();
  const [code, setCode] = useState(false), [edit, setEdit] = useState<DuoSummary | null>(null), [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [view, setView] = useState<'connect' | 'friends'>('connect');
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const { mine, discover } = q.data, cards = discover.filter((d) => !gone.has(d.id));
  const liked = (card: DuoCard, r: DuoLikeResult) => {
    setGone((g) => new Set(g).add(card.id));
    if (r.matched && r.roomId) { void client.invalidateQueries({ queryKey: ['groups'] }); toast(t('duoMatchTitle')); nav.navigate('Chat', { roomId: r.roomId }); }
  };
  return (
    <>
      <Pills value={view} onChange={setView} options={[['connect', t('duoConnect')], ['friends', t('duoFriends')]]} />
      {view === 'connect' ? <>
        {!mine.length ? (
          <Notice icon="people-outline" title={t('duoEmpty')} body={t('duoEmptyBody')}><Button kind="sky" icon="person-add" label={t('addFriend')} onPress={() => setCode(true)} /></Notice>
        ) : <>
          <View style={[row, { gap: 12 }]}>
            <View style={{ flexDirection: 'row' }}>
              <Avatar photo={me.photos[0] ?? null} size={44} ring />
              {mine.map((d, k) => <View key={d.id} style={{ marginLeft: -12, zIndex: -k - 1 }}><Avatar photo={d.partner.photo} size={44} ring /></View>)}
            </View>
            <View style={{ flex: 1 }}><Txt kind="small" color={c.soft}>{t('teamedWith')}</Txt><Txt kind="strong" numberOfLines={1}>{mine.map((d) => d.partner.name).join(', ')}</Txt></View>
          </View>
          {!cards.length && <Notice icon="people-outline" title={t('duoNone')} body={t('duoNoneBody')} />}
          {cards.map((d) => <DuoTile key={d.id} card={d} me={me} onLiked={(r) => liked(d, r)} />)}
        </>}
      </> : <>
        <Head title={t('yourDuos', { n: mine.length, max: LIMITS.maxDuos })} />
        {mine.map((d) => <PersonRow key={d.id} person={d.partner} note={d.line || t('duoLineHint')} onPress={() => setEdit(d)} right={<Ionicons name="chevron-forward" size={20} color={c.soft} />} />)}
        {mine.length < LIMITS.maxDuos && <Button kind="quiet" icon="person-add-outline" label={mine.length ? t('addOneMore') : t('addFriend')} onPress={() => setCode(true)} />}
        <Button kind="plain" icon="key-outline" label={t('connectCode')} onPress={() => setCode(true)} />
      </>}
      {code && <CodeSheet onClose={() => setCode(false)} />}
      {edit && <DuoEdit duo={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

/* ---------- Calls ---------- */

function CallTimesSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n(), client = useQueryClient(), { busy, run } = useAction();
  const now = new Date();
  const at = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d; };
  const options = [21, 22, 23].map(at).filter((d) => d > now);
  if (!options.length) options.push(new Date(now.getTime() + 3600_000), new Date(now.getTime() + 2 * 3600_000));
  const set = (until: Date | null) => void run(async () => {
    client.setQueryData(['me'], await api<Me>('PUT', '/me/call-times', { until: until?.toISOString() ?? null }));
    void client.invalidateQueries({ queryKey: ['rooms'] }); onClose();
  });
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('callTimes')}</Txt>
      <Txt kind="small">{t('openCallsNote')}</Txt>
      {options.map((d) => <Button key={d.toISOString()} kind="quiet" icon="call-outline" label={t('openUntil', { time: timeOf(d.toISOString()) })} disabled={busy} onPress={() => set(d)} />)}
      <Button kind="plain" icon="close-circle-outline" label={t('closeCalls')} disabled={busy} onPress={() => set(null)} />
    </Sheet>
  );
}

function CallsSection({ me }: { me: Me }) {
  const { t } = useI18n(), c = useTheme(), rooms = useRooms(), calls = useCalls(), startCall = useStartCall();
  const [times, setTimes] = useState(false);
  const open = !!me.callsUntil && Date.parse(me.callsUntil) > Date.now();
  const now = Date.now(), ready = (rooms.data ?? []).filter((r) => r.otherCallsUntil && Date.parse(r.otherCallsUntil) > now);
  const status = (x: CallInfo): string => {
    if (x.status === 'ANSWERED' && x.answeredAt && x.endedAt) return `${t(x.outgoing ? 'outgoing' : 'incomingLabel')}, ${t('minutes', { n: Math.max(1, Math.round((Date.parse(x.endedAt) - Date.parse(x.answeredAt)) / 60000)) })}`;
    return x.status === 'MISSED' ? t('callMissed') : x.status === 'DECLINED' ? t('callDeclined') : t(x.outgoing ? 'outgoing' : 'incomingLabel');
  };
  return (
    <>
      <View style={[row, { padding: 16, borderRadius: 20, backgroundColor: open ? c.raised : c.card, borderWidth: open ? 0 : 1.5, borderColor: c.line }]}>
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: open ? c.sky : c.raised, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={open ? 'call' : 'call-outline'} size={22} color={open ? c.onSky : c.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt kind="strong">{open ? t('callsOpen') : t('callsClosed')}</Txt>
          <Txt kind="small" color={c.soft}>{open ? t('untilTime', { time: timeOf(me.callsUntil!) }) : t('openCallsNote')}</Txt>
        </View>
        <Button kind="quiet" label={t('change')} onPress={() => setTimes(true)} style={{ minHeight: 42, paddingHorizontal: 16 }} />
      </View>
      <Head title={t('people')} note={t('openNow')} />
      {rooms.isPending ? <Loading /> : !ready.length ? <Txt color={c.soft}>{t('noOpen')}. {t('noOpenBody')}</Txt>
        : ready.map((r) => (
          <PersonRow key={r.id} person={asPerson(r.other)} note={t('openUntil', { time: timeOf(r.otherCallsUntil!) })}
            right={<Button kind="sky" icon="call" label={t('call')} onPress={() => startCall(asPerson(r.other), false)} style={{ minHeight: 42, paddingHorizontal: 16 }} />} />
        ))}
      <Head title={t('callHistory')} />
      {calls.isPending ? <Loading /> : !calls.data?.length ? <Txt color={c.soft}>{t('noCalls')}</Txt>
        : calls.data.map((x) => (
          <PersonRow key={x.id} person={x.other} note={`${status(x)}. ${dayTime(x.createdAt)}`}
            right={<Ionicons name={x.status === 'MISSED' ? 'call-outline' : x.video ? 'videocam-outline' : x.outgoing ? 'arrow-up-outline' : 'arrow-down-outline'} size={20} color={x.status === 'MISSED' ? c.danger : c.soft} />} />
        ))}
      {times && <CallTimesSheet onClose={() => setTimes(false)} />}
    </>
  );
}

/* ---------- Private rooms ---------- */

function NewRoomSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n(), nav = useNavigation<Nav>(), client = useQueryClient(), rooms = useRooms(), { busy, run } = useAction();
  const [name, setName] = useState(''), [ids, setIds] = useState<string[]>([]);
  const options = (rooms.data ?? []).map((r) => ({ id: r.other.userId, en: r.other.name, ml: r.other.name }));
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('newRoom')}</Txt>
      <Field label={t('roomName')} placeholder={t('roomNameHint')} value={name} onChangeText={setName} maxLength={LIMITS.roomName} />
      {options.length ? <Chips label={t('inviteMatches')} options={options} max={LIMITS.roomMembers - 1} value={ids} onChange={setIds} /> : <Txt>{t('noMatchesToInvite')}</Txt>}
      <Button kind="sky" label={t('createRoom')} busy={busy} disabled={!name.trim()} onPress={() => void run(async () => {
        const r = await api<{ id: string }>('POST', '/rooms/groups', { name: name.trim(), invite: ids });
        void client.invalidateQueries({ queryKey: ['groups'] }); onClose(); nav.navigate('Chat', { roomId: r.id });
      })} />
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function RoomsSection() {
  const { t } = useI18n(), c = useTheme(), nav = useNavigation<Nav>(), q = useGroups(), client = useQueryClient(), { busy, run } = useAction();
  const [create, setCreate] = useState(false), [inviteId, setInviteId] = useState<string | null>(null);
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const groups = q.data.rooms.filter((r) => r.type === 'GROUP'), live = groups.filter((r) => !r.closedAt), closed = groups.filter((r) => r.closedAt);
  const invite = q.data.invites.find((x) => x.id === inviteId);
  const reply = (accept: boolean) => void run(async () => {
    await api('POST', `/rooms/invites/${invite!.id}`, { accept });
    await client.invalidateQueries({ queryKey: ['groups'] }); setInviteId(null);
    if (accept) nav.navigate('Chat', { roomId: invite!.roomId });
  });
  const roomRow = (r: (typeof groups)[number]) => (
    <Pressable key={r.id} accessibilityRole="button" onPress={() => nav.navigate('Chat', { roomId: r.id })} style={({ pressed }) => [row, { gap: 14, paddingVertical: 8, opacity: pressed ? 0.7 : 1 }]}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: r.closedAt ? c.raised : c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={r.closedAt ? 'lock-closed-outline' : 'people'} size={22} color={r.closedAt ? c.soft : c.onSky} /></View>
      <View style={{ flex: 1 }}>
        <Txt kind="strong" style={{ fontSize: 17 }} numberOfLines={1}>{r.name}</Txt>
        <Txt kind="small" color={c.soft} numberOfLines={1}>{r.closedAt ? t('closedRead') : t('memberCount', { n: r.members.length + 1 })}</Txt>
      </View>
      {r.unread > 0 && <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Txt kind="small" color={c.onSky} style={{ fontFamily: font.bold }}>{r.unread}</Txt></View>}
    </Pressable>
  );
  return (
    <>
      <Button kind="sky" icon="add" label={t('newRoom')} onPress={() => setCreate(true)} />
      {!!q.data.invites.length && <>
        <Head title={t('invites')} />
        {q.data.invites.map((x) => (
          <PersonRow key={x.id} person={x.from} note={`${t('invitedYou', { name: x.from.name })}: ${x.roomName}`}
            right={<Button kind="quiet" label={t('view')} onPress={() => setInviteId(x.id)} style={{ minHeight: 42, paddingHorizontal: 16 }} />} />
        ))}
      </>}
      <Head title={t('yourRooms')} />
      {live.length ? live.map(roomRow) : <Txt color={c.soft}>{t('roomsNone')}. {t('roomsNoneBody')}</Txt>}
      {!!closed.length && <><Head title={t('history')} />{closed.map(roomRow)}</>}
      {create && <NewRoomSheet onClose={() => setCreate(false)} />}
      <Sheet open={!!invite} onClose={() => setInviteId(null)}>
        {invite && <>
          <Txt kind="title">{invite.roomName}</Txt>
          <Txt>{t('invitedYou', { name: invite.from.name })}. {t('memberCount', { n: invite.memberCount })}</Txt>
          <Button kind="sky" label={t('joinRoom')} busy={busy} onPress={() => reply(true)} />
          <Button kind="quiet" label={t('declineDate')} disabled={busy} onPress={() => reply(false)} />
        </>}
      </Sheet>
    </>
  );
}

function Pills<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[] }) {
  const c = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: 'center' }}>
      {options.map(([id, text]) => {
        const on = id === value;
        return (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(id)}
            style={{ minHeight: 42, borderRadius: 21, borderWidth: 1.5, paddingHorizontal: 18, justifyContent: 'center', backgroundColor: on ? c.sky : c.bg, borderColor: on ? c.sky : c.edge }}>
            <Txt kind="strong" style={{ fontSize: 15 }} color={on ? c.onSky : c.text}>{text}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Standouts() {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), me = useMe();
  const [section, setSection] = useState<SectionId>('for');
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingTop: i.top + 20, gap: 16, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <Txt kind="display">{t('standouts')}</Txt>
      <Pills value={section} onChange={setSection} options={SECTIONS.map(([id, k]) => [id, t(k as Key)] as const)} />
      {!me.data ? <Loading /> : section === 'for' ? <ForYou /> : section === 'duo' ? <DuoSection me={me.data} /> : section === 'calls' ? <CallsSection me={me.data} /> : <RoomsSection />}
    </ScrollView>
  );
}
