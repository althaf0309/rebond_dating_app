import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { focusManager, InfiniteData, QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { io, Socket } from 'socket.io-client';
import type { CallInfo, ClientEvents, DuosResult, GroupsResult, IncomingLikes, Me, Message, Prices, RoomSummary, ServerEvents, Sku, StandoutsResult, TalkResult, Earnings } from '@app/shared';
import { priceOf } from '@app/shared';
import { api, API_URL, ApiError, refreshSession, session } from './api';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});
if (Platform.OS !== 'web') AppState.addEventListener('change', (st) => focusManager.setFocused(st === 'active'));

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('GET', '/me') });
export const useRooms = () => useQuery({ queryKey: ['rooms'], queryFn: () => api<RoomSummary[]>('GET', '/rooms') });
export const useStandouts = () => useQuery({ queryKey: ['standouts'], queryFn: () => api<StandoutsResult>('GET', '/standouts'), staleTime: 10 * 60_000 });
export const useGroups = () => useQuery({ queryKey: ['groups'], queryFn: () => api<GroupsResult>('GET', '/rooms/groups') });
export const useDuos = () => useQuery({ queryKey: ['duos'], queryFn: () => api<DuosResult>('GET', '/duos') });
export const useCalls = () => useQuery({ queryKey: ['calls'], queryFn: () => api<CallInfo[]>('GET', '/calls') });
/** The Calling area: people taking paid calls, your private chats there, and your paid calls. Separate from dating. */
export const useTalk = () => useQuery({ queryKey: ['talk'], queryFn: () => api<TalkResult>('GET', '/talk') });
export const useTalkCalls = () => useQuery({ queryKey: ['talkCalls'], queryFn: () => api<CallInfo[]>('GET', '/calls?talk=1') });
export const useEarnings = () => useQuery({ queryKey: ['earnings'], queryFn: () => api<Earnings>('GET', '/talk/earnings') });
/**
 * Live prices, which an owner can change on the dashboard. Until they load, the catalog defaults
 * show; a purchase always sends the price on screen, and the server refuses it if that is stale.
 */
export const usePrices = () => useQuery({ queryKey: ['prices'], queryFn: () => api<Prices>('GET', '/payments/prices'), staleTime: 5 * 60_000 });
export function usePrice() {
  const { data } = usePrices();
  return (sku: Sku) => priceOf(data, sku);
}
export const useIncoming = () => useQuery({ queryKey: ['incoming'], queryFn: () => api<IncomingLikes>('GET', '/likes/incoming') });

/** Replaces a message wherever it is, such as a date that was just answered. */
export function updateMessage(client: QueryClient, m: Message) {
  client.setQueryData<InfiniteData<Message[]>>(['messages', m.roomId], (d) => d && { ...d, pages: d.pages.map((p) => p.map((x) => (x.id === m.id ? m : x))) });
}

/** Adds a message to the newest page unless it is already there. */
export function putMessage(client: QueryClient, m: Message) {
  client.setQueryData<InfiniteData<Message[]>>(['messages', m.roomId], (d) =>
    !d || d.pages.some((p) => p.some((x) => x.id === m.id)) ? d : { ...d, pages: [[m, ...d.pages[0]], ...d.pages.slice(1)] });
}

type AppSocket = Socket<ServerEvents, ClientEvents>;
const SocketCtx = createContext<AppSocket | null>(null);
export const useSocket = () => useContext(SocketCtx);

/** Mount while signed in. Keeps chat caches live and refetches after any gap in the connection. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [socket] = useState<AppSocket>(() => io(API_URL, { autoConnect: false, transports: ['websocket'], auth: (cb) => cb({ token: session.accessToken() }) }));
  useEffect(() => {
    let live = true;
    const refetch = () => { for (const k of ['rooms', 'incoming', 'groups', 'talk']) void client.invalidateQueries({ queryKey: [k] }); };
    socket.on('connect', () => { refetch(); void client.invalidateQueries({ queryKey: ['me'] }); void client.invalidateQueries({ queryKey: ['messages'] }); });
    // The server drops sockets whose access token has expired; get a new one and come back.
    socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect') return;
      setTimeout(() => { if (live) void refreshSession().then((ok) => { if (ok && live) socket.connect(); }).catch(() => { if (live) socket.connect(); }); }, 1500);
    });
    socket.on('message:new', (m) => { putMessage(client, m); refetch(); });
    socket.on('message:read', refetch);
    socket.on('message:updated', (m) => { updateMessage(client, m); void client.invalidateQueries({ queryKey: ['checkins', m.roomId] }); });
    socket.on('groups:updated', () => { for (const k of ['groups', 'duos']) void client.invalidateQueries({ queryKey: [k] }); });
    socket.on('call:ended', () => { for (const k of ['calls', 'talkCalls', 'me']) void client.invalidateQueries({ queryKey: [k] }); });
    socket.on('talk:updated', () => { void client.invalidateQueries({ queryKey: ['talk'] }); });
    socket.on('match:new', refetch);
    socket.on('match:ended', refetch);
    socket.on('account:updated', () => { for (const k of ['me', 'earnings']) void client.invalidateQueries({ queryKey: [k] }); });
    socket.connect();
    return () => { live = false; socket.removeAllListeners(); socket.disconnect(); };
  }, [client, socket]);
  return <SocketCtx.Provider value={socket}>{children}</SocketCtx.Provider>;
}
