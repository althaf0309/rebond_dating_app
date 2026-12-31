import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LIMITS, sparksPerMinute, type CallInfo, type Person } from '@app/shared';
import { api, mediaUrl } from '../lib/api';
import { useMe, useSocket } from '../lib/data';
import { useI18n } from '../lib/i18n';
import { callsSupported, canSwitchSpeaker, canVideo, getMedia, type GuardReason, isMediaError, newPeer, setSpeaker, startCallAudio, stopCallAudio, Video, watchGuard } from '../lib/rtc';
import { secureScreen, useSecureScreen } from '../lib/secure';
import { useTheme } from '../lib/theme';
import { IconButton, row, Txt, useErrorText, useToast } from './kit';

type Phase = 'outgoing' | 'incoming' | 'connecting' | 'live';
/** guard: why the sender's camera picture is black right now (null: it isn't). */
type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; guard?: GuardReason | null };
const Ctx = createContext<(p: Person, video: boolean, talk?: boolean) => void>(() => {});
/** Starts a call: with a match (free), or with talk set, a paid call in the Calling area. */
export const useStartCall = () => useContext(Ctx);
/**
 * Ringing, answering and the call screen. WebRTC carries the media straight between the two
 * phones; the server only relays the set-up messages. On phones this needs a development build
 * with react-native-webrtc (see lib/rtc.native.ts); Expo Go cannot place calls.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), socket = useSocket(), toast = useToast(), errorText = useErrorText(), client = useQueryClient(), me = useMe().data;
  const [call, setCall] = useState<CallInfo | null>(null), [phase, setPhase] = useState<Phase>('outgoing');
  const [local, setLocal] = useState<MediaStream | null>(null), [remote, setRemote] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false), [cameraOff, setCameraOff] = useState(false), [speaker, setSpeakerOn] = useState(false);
  const [guard, setGuard] = useState<GuardReason | null>(null), [theirGuard, setTheirGuard] = useState<GuardReason | null>(null);
  const pc = useRef<RTCPeerConnection | null>(null), queued = useRef<RTCIceCandidateInit[]>([]), callRef = useRef<CallInfo | null>(null);
  callRef.current = call;

  const cleanup = useCallback(() => {
    pc.current?.close(); pc.current = null; queued.current = [];
    setLocal((s) => { s?.getTracks().forEach((x) => x.stop()); return null; });
    setRemote(null); setCall(null); setMuted(false); setCameraOff(false); setSpeakerOn(false); setGuard(null); setTheirGuard(null); stopCallAudio();
    void secureScreen('call', false);
    for (const k of ['calls', 'talkCalls', 'me']) void client.invalidateQueries({ queryKey: [k] });
  }, [client]);

  /** Camera and microphone, and a peer connection that sends its ICE candidates to the other side. */
  const prepare = useCallback(async (callId: string, wantVideo: boolean) => {
    // No camera without the face check: elsewhere a video call is answered and made as voice.
    const video = wantVideo && canVideo();
    const media = await getMedia(video);
    startCallAudio(video); setSpeakerOn(video);
    setLocal(media);
    const { iceServers } = await api<{ iceServers: RTCIceServer[] }>('GET', '/calls/ice');
    const conn = newPeer({ iceServers });
    media.getTracks().forEach((track) => conn.addTrack(track, media));
    conn.ontrack = (e) => { setRemote(e.streams[0]); setPhase('live'); };
    conn.onicecandidate = (e) => { if (e.candidate) socket?.emit('call:signal', { callId, data: { candidate: e.candidate.toJSON() } }); };
    conn.onconnectionstatechange = () => { if (conn.connectionState === 'failed') void api('POST', `/calls/${callId}/end`).catch(() => {}); };
    pc.current = conn;
    return conn;
  }, [socket]);

  const start = useCallback((p: Person, video: boolean, talk = false) => {
    if (!callsSupported()) return toast(t('callsNeedWeb'));
    void (async () => {
      try {
        await secureScreen('call', true); // before the call screen opens (see lib/secure)
        const info = await api<CallInfo>('POST', '/calls', { userId: p.userId, video: video && canVideo(), talk });
        setCall(info); setPhase('outgoing');
        await prepare(info.id, video);
      } catch (e) {
        toast(isMediaError(e) ? t('callMediaDenied') : errorText(e));
        if (callRef.current) void api('POST', `/calls/${callRef.current.id}/end`).catch(() => {});
        cleanup();
      }
    })();
  }, [toast, t, prepare, errorText, cleanup]);

  useEffect(() => {
    if (!socket) return;
    const onIncoming = ({ call: incoming }: { call: CallInfo }) => {
      if (callRef.current) return; // already on a call; it will ring out as missed
      void secureScreen('call', true).then(() => {
        if (callRef.current) return;
        setCall(incoming); setPhase('incoming');
      });
    };
    const onAnswered = async ({ callId }: { callId: string }) => {
      const cur = callRef.current;
      if (!cur || cur.id !== callId || !cur.outgoing || !pc.current) return;
      setPhase('connecting');
      const offer = await pc.current.createOffer();
      await pc.current.setLocalDescription(offer);
      socket.emit('call:signal', { callId, data: { sdp: { type: offer.type, sdp: offer.sdp } } });
    };
    const onSignal = async ({ callId, data }: { callId: string; data: unknown }) => {
      const conn = pc.current, d = data as Signal;
      if (callRef.current?.id !== callId) return;
      if (d.guard !== undefined) return setTheirGuard(d.guard);
      if (!conn) return;
      if (d.sdp) {
        await conn.setRemoteDescription(d.sdp);
        for (const cand of queued.current.splice(0)) await conn.addIceCandidate(cand);
        if (d.sdp.type === 'offer') {
          const answer = await conn.createAnswer();
          await conn.setLocalDescription(answer);
          socket.emit('call:signal', { callId, data: { sdp: { type: answer.type, sdp: answer.sdp } } });
        }
      } else if (d.candidate) {
        if (conn.remoteDescription) await conn.addIceCandidate(d.candidate); else queued.current.push(d.candidate);
      }
    };
    const onEnded = ({ callId, status, reason }: { callId: string; status: CallInfo['status']; reason?: 'NO_SPARKS' }) => {
      if (callRef.current?.id !== callId) return;
      toast(reason === 'NO_SPARKS' ? t(callRef.current.outgoing ? 'sparksRanOut' : 'theirSparksRanOut') : t(status === 'DECLINED' ? 'callDeclined' : status === 'MISSED' && callRef.current.status === 'RINGING' ? 'callMissed' : 'callEnded'));
      cleanup();
    };
    const onVoice = ({ callId }: { callId: string }) => {
      const cur = callRef.current;
      if (cur?.id !== callId) return;
      setLocal((s) => { s?.getVideoTracks().forEach((x) => x.stop()); return s; });
      setCall({ ...cur, video: false }); setTheirGuard(null); toast(t('videoToVoice'));
    };
    const onShot = ({ name }: { name: string }) => toast(t('tookScreenshot', { name }));
    const answered = (e: { callId: string }) => void onAnswered(e);
    const signal = (e: { callId: string; data: unknown }) => void onSignal(e);
    socket.on('call:incoming', onIncoming); socket.on('call:answered', answered); socket.on('call:signal', signal); socket.on('call:ended', onEnded);
    socket.on('call:voice', onVoice); socket.on('screenshot', onShot);
    return () => {
      socket.off('call:incoming', onIncoming); socket.off('call:answered', answered); socket.off('call:signal', signal); socket.off('call:ended', onEnded);
      socket.off('call:voice', onVoice); socket.off('screenshot', onShot);
    };
  }, [socket, cleanup, toast, t]);

  const answer = async () => {
    const cur = call!;
    if (!callsSupported()) { toast(t('callsNeedWeb')); return void decline(); }
    try {
      setPhase('connecting');
      await prepare(cur.id, cur.video);
      await api('POST', `/calls/${cur.id}/answer`);
      setCall({ ...cur, status: 'ANSWERED' });
    } catch (e) {
      toast(isMediaError(e) ? t('callMediaDenied') : errorText(e));
      void api('POST', `/calls/${cur.id}/decline`).catch(() => {});
      cleanup();
    }
  };
  const decline = async () => { const id = call?.id; cleanup(); if (id) await api('POST', `/calls/${id}/decline`).catch(() => {}); };
  const hangUp = async () => { const id = call?.id; cleanup(); if (id) await api('POST', `/calls/${id}/end`).catch(() => {}); };
  const toggle = (kind: 'audio' | 'video') => {
    local?.getTracks().filter((x) => x.kind === kind).forEach((x) => { x.enabled = !x.enabled; });
    if (kind === 'audio') setMuted((m) => !m); else setCameraOff((v) => !v);
  };

  // The face check: follow it while our camera is on, and tell the other side, so their screen says
  // why our picture is black. Blocked for too long while connected: the call carries on as voice.
  const hasCamera = !!call?.video && !!local?.getVideoTracks().length;
  useEffect(() => (hasCamera ? watchGuard(setGuard) : setGuard(null)), [hasCamera]);
  useEffect(() => {
    if (call?.video && socket) socket.emit('call:signal', { callId: call.id, data: { guard: hasCamera ? guard : 'UNAVAILABLE' } });
  }, [guard, hasCamera, call?.id, call?.video, phase, socket]);
  const blocked = hasCamera && guard !== null;
  useEffect(() => {
    if (!blocked || phase !== 'live' || !call) return;
    const id = call.id, timer = setTimeout(() => void api('POST', `/calls/${id}/voice`).catch(() => {}), LIMITS.videoBlockedSeconds * 1000);
    return () => clearTimeout(timer);
  }, [blocked, phase, call?.id]);
  // iPhones can't stop a screenshot of the call; the other person is told instead.
  useSecureScreen('call-shots', () => { if (callRef.current) void api('POST', `/calls/${callRef.current.id}/screenshot`).catch(() => {}); }, !!call);

  // A running clock once the two of you are connected.
  const [since, setSince] = useState<number | null>(null), [, tick] = useState(0);
  useEffect(() => {
    if (phase !== 'live' || !call) { setSince(null); return; }
    setSince(Date.now());
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase, call?.id]);
  const secs = since ? Math.floor((Date.now() - since) / 1000) : 0;
  const other = call?.other;
  const status = phase === 'incoming' ? t(call?.video ? 'incomingVideo' : 'incomingCall', { name: other?.name ?? '' })
    : phase === 'outgoing' ? t('calling', { name: other?.name ?? '' }) : phase === 'connecting' ? t('connecting') : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const showVideo = !!call?.video && phase === 'live';
  // Paid calls: each minute is paid as it starts, so the caller sees how many more their Sparks cover
  // (the server ends the call after the last one); the person who answers earns from it.
  const paidNote = !call?.talk ? null : !call.outgoing ? t(phase === 'live' ? 'callEarning' : 'callEarnsYou')
    : t('sparkMinutesLeft', { n: Math.floor((me?.sparks ?? 0) / sparksPerMinute(call.video)) + (phase === 'live' ? 1 : 0) });
  return (
    <Ctx.Provider value={start}>
      {children}
      <Modal visible={!!call} animationType="fade" onRequestClose={() => void (phase === 'incoming' ? decline() : hangUp())}>
        <View style={{ flex: 1, backgroundColor: showVideo ? '#0B0D10' : c.raised, paddingTop: i.top + 40, paddingBottom: i.bottom + 32, alignItems: 'center' }}>
          {showVideo && <Video stream={remote} style={StyleSheet.absoluteFill} />}
          {showVideo && theirGuard && <View style={[StyleSheet.absoluteFill, { backgroundColor: '#0B0D10', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 }]}>
            <Ionicons name="eye-off-outline" size={40} color="#FFFFFF" />
            <Txt kind="title" color="#FFFFFF" style={{ textAlign: 'center' }}>{t('theirVideoPaused', { name: other?.name ?? '' })}</Txt>
          </View>}
          {!showVideo && remote && <Video stream={remote} style={{ width: 1, height: 1, opacity: 0 }} />}
          {hasCamera && <View style={{ position: 'absolute', top: i.top + 16, right: 16, width: 110, height: 150, borderRadius: 16, overflow: 'hidden', backgroundColor: '#0B0D10' }}>
            <Video stream={local} mirrored muted style={{ width: '100%', height: '100%' }} />
            {blocked && <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B0D10' }]}><Ionicons name="eye-off-outline" size={30} color="#FFFFFF" /></View>}
          </View>}
          {!showVideo && <View style={{ alignItems: 'center', gap: 14, marginTop: 40 }}>
            <View style={{ padding: 6, borderRadius: 90, borderWidth: 4, borderColor: c.sky }}>
              <Image source={other?.photo ? { uri: mediaUrl(other.photo.url), cacheKey: other.photo.id } : undefined} style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: c.line }} />
            </View>
            <Txt kind="display" style={{ textAlign: 'center' }}>{other?.name}</Txt>
          </View>}
          <Txt kind="title" color={showVideo ? '#FFFFFF' : c.soft} accessibilityLiveRegion="polite" style={{ marginTop: showVideo ? 0 : 8, textAlign: 'center' }}>{status}</Txt>
          {paidNote && <View style={[row, { gap: 6, marginTop: 10, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: showVideo ? '#0B0D1099' : c.card }]}>
            <Ionicons name="sparkles" size={15} color={c.accent} /><Txt kind="small" color={showVideo ? '#FFFFFF' : c.text}>{paidNote}</Txt>
          </View>}
          <View style={{ flex: 1 }} />
          {hasCamera && phase !== 'incoming' && (blocked || phase !== 'live') && <View accessibilityLiveRegion="polite" style={{ marginHorizontal: 24, marginBottom: 20, padding: 14, borderRadius: 18, backgroundColor: blocked ? '#0B0D10CC' : c.card, gap: 4, maxWidth: 420 }}>
            {blocked && <Txt kind="strong" color="#FFFFFF" style={{ textAlign: 'center' }}>{t(`guard${guard!}` as const)}</Txt>}
            <Txt kind="small" color={blocked ? '#FFFFFF' : c.soft} style={{ textAlign: 'center' }}>{t('guardRule', { n: LIMITS.videoBlockedSeconds })}</Txt>
          </View>}
          {phase === 'incoming' ? (
            <View style={[row, { gap: 48 }]}>
              <IconButton tone="solid" size={72} name="call" label={t('declineCall')} onPress={() => void decline()} style={{ backgroundColor: c.danger, borderColor: c.danger, transform: [{ rotate: '135deg' }] }} />
              <IconButton tone="sky" size={72} name={call?.video ? 'videocam' : 'call'} label={t('answer')} onPress={() => void answer()} />
            </View>
          ) : (
            <View style={[row, { gap: 24 }]}>
              <IconButton tone="outline" size={60} name={muted ? 'mic-off' : 'mic'} label={muted ? t('unmute') : t('mute')} onPress={() => toggle('audio')} style={{ backgroundColor: '#FFFFFF' }} />
              {canSwitchSpeaker && <IconButton tone={speaker ? 'sky' : 'outline'} size={60} name={speaker ? 'volume-high' : 'volume-medium-outline'} label={speaker ? t('speakerOff') : t('speakerOn')}
                onPress={() => { setSpeaker(!speaker); setSpeakerOn(!speaker); }} style={speaker ? undefined : { backgroundColor: '#FFFFFF' }} />}
              {hasCamera && <IconButton tone="outline" size={60} name={cameraOff ? 'videocam-off' : 'videocam'} label={cameraOff ? t('cameraOn') : t('cameraOff')} onPress={() => toggle('video')} style={{ backgroundColor: '#FFFFFF' }} />}
              <IconButton tone="solid" size={72} name="call" label={t('hangUp')} onPress={() => void hangUp()} style={{ backgroundColor: c.danger, borderColor: c.danger, transform: [{ rotate: '135deg' }] }} />
            </View>
          )}
        </View>
      </Modal>
    </Ctx.Provider>
  );
}
