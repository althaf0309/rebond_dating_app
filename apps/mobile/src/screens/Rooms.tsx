import { useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GroupSummary, Message, Photo, RoomSummary as Room } from '@app/shared';
import { mediaUrl } from '../lib/api';
import { useGroups, useRooms } from '../lib/data';
import { useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { font, useTheme } from '../lib/theme';
import { LoadError, Loading, Notice, row, Txt } from '../ui/kit';

type Line = { id: string; name: string; photos: (Photo | null)[]; preview: string; unread: number; fresh: boolean; group: boolean };
type Item = { head: string; toggle?: boolean } | { line: Line };
/** It is your turn when they spoke last, or when nobody has spoken yet. */
const yourTurn = (r: Room) => !r.lastMessage || r.lastMessage.senderId === r.other.userId;

/** One line of text for a message in a list. */
export function useMessageText() {
  const { t } = useI18n();
  return (m: Message) => (m.kind === 'PHOTO' ? t('photoMsg') : m.kind === 'VOICE' ? t('voiceMsg') : m.kind === 'DATE' ? t('dateMsg', { place: m.date?.place ?? '' }) : m.body);
}

export function Rooms() {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const rooms = useRooms(), groups = useGroups(), text = useMessageText();
  const [showHidden, setShowHidden] = useState(false);
  if (rooms.isPending || groups.isPending) return <Loading />;
  if (!rooms.data || !groups.data) return <LoadError onRetry={() => { void rooms.refetch(); void groups.refetch(); }} />;

  const dating = (r: Room): Line => {
    const last = r.lastMessage;
    return {
      id: r.id, name: r.other.name, photos: [r.other.photos[0] ?? null], unread: r.unread, fresh: r.unread > 0 || !last, group: false,
      preview: !last ? t('newMatch') : last.senderId === r.other.userId ? text(last) : t('you', { text: text(last) }),
    };
  };
  const duo = (g: GroupSummary): Line => {
    const last = g.lastMessage, from = last && g.members.find((p) => p.userId === last.senderId);
    return {
      id: g.id, name: g.name || g.members.map((p) => p.name).join(', '), photos: g.members.slice(0, 3).map((p) => p.photo), unread: g.unread, fresh: g.unread > 0, group: true,
      preview: !last ? t('memberCount', { n: g.members.length + 1 }) : from ? `${from.name}: ${text(last)}` : t('you', { text: text(last) }),
    };
  };
  const visible = rooms.data.filter((r) => !r.hidden), duos = groups.data.rooms.filter((g) => g.type === 'DUO' && !g.closedAt);
  const hidden = [...rooms.data.filter((r) => r.hidden).map(dating), ...duos.filter((g) => g.hidden).map(duo)];
  const mine = visible.filter(yourTurn), theirs = visible.filter((r) => !yourTurn(r)), duoLines = duos.filter((g) => !g.hidden).map(duo);
  const items: Item[] = [
    ...(mine.length ? [{ head: t('yourTurn', { n: mine.length }) }, ...mine.map((r) => ({ line: dating(r) }))] : []),
    ...(theirs.length ? [{ head: t('theirTurn', { n: theirs.length }) }, ...theirs.map((r) => ({ line: dating(r) }))] : []),
    ...(duoLines.length ? [{ head: t('duoChats') }, ...duoLines.map((line) => ({ line }))] : []),
    ...(hidden.length ? [{ head: t('hiddenChats', { n: hidden.length }), toggle: true }, ...(showHidden ? hidden.map((line) => ({ line })) : [])] : []),
  ];
  return (
    <FlatList
      data={items} keyExtractor={(x) => ('head' in x ? x.head : x.line.id)} style={{ backgroundColor: c.bg }}
      onRefresh={() => { void rooms.refetch(); void groups.refetch(); }} refreshing={rooms.isRefetching && !rooms.isFetchedAfterMount}
      contentContainerStyle={{ flexGrow: 1, padding: 16, paddingTop: i.top + 20, width: '100%', maxWidth: 560, alignSelf: 'center' }}
      ListHeaderComponent={<View style={{ gap: 14, marginBottom: 4 }}><Txt kind="display">{t('rooms')}</Txt></View>}
      ListEmptyComponent={<Notice icon="chatbubbles-outline" title={t('roomsEmptyTitle')} body={t('roomsEmptyBody')} />}
      renderItem={({ item }) => {
        if ('head' in item) {
          if (!item.toggle) return <Txt kind="strong" color={c.soft} style={{ fontSize: 16, marginTop: 14, marginBottom: 2, marginHorizontal: 4 }}>{item.head}</Txt>;
          return (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showHidden }} onPress={() => setShowHidden((v) => !v)} style={[row, { gap: 8, marginTop: 18, paddingVertical: 8, marginHorizontal: 4 }]}>
              <Ionicons name="eye-off-outline" size={18} color={c.soft} />
              <Txt kind="strong" color={c.soft} style={{ fontSize: 16, flex: 1 }}>{item.head}</Txt>
              <Ionicons name={showHidden ? 'chevron-up' : 'chevron-down'} size={18} color={c.soft} />
            </Pressable>
          );
        }
        const l = item.line;
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={`${l.name}. ${l.preview}`} onPress={() => nav.navigate('Chat', { roomId: l.id })} style={({ pressed }) => [row, { gap: 14, paddingVertical: 10, opacity: pressed ? 0.7 : 1 }]}>
            {l.group ? (
              <View style={{ width: 62, height: 62 }}>
                {l.photos.slice(0, 2).map((p, k) => (
                  <Image key={k} source={p ? { uri: mediaUrl(p.url), cacheKey: p.id } : undefined}
                    style={{ position: 'absolute', width: 42, height: 42, borderRadius: 21, borderWidth: 2, borderColor: c.bg, backgroundColor: c.raised, left: k ? 20 : 0, top: k ? 20 : 0 }} />
                ))}
              </View>
            ) : <Image source={{ uri: mediaUrl(l.photos[0]?.url ?? ''), cacheKey: l.photos[0]?.id }} style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: c.raised }} />}
            <View style={{ flex: 1 }}>
              <Txt kind="strong" numberOfLines={1} style={{ fontSize: 18, fontFamily: font.bold }}>{l.name}</Txt>
              <Txt kind={l.fresh ? 'strong' : 'body'} numberOfLines={1} color={l.fresh ? c.text : c.soft}>{l.preview}</Txt>
            </View>
            {l.unread > 0 && <View style={{ minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 7, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Txt kind="strong" color={c.onSky} style={{ fontSize: 15, lineHeight: 20 }}>{l.unread}</Txt></View>}
          </Pressable>
        );
      }}
    />
  );
}
