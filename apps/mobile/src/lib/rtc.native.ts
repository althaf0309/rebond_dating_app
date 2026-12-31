import { createElement } from 'react';
import { NativeModules } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type * as WebRTC from 'react-native-webrtc';
import type InCallManagerT from 'react-native-incall-manager';
import { GUARD_EFFECT, guardAvailable, guardReason, onGuardChange, type GuardReason } from '../../modules/call-guard';

export type { GuardReason };

/**
 * Phone calls through react-native-webrtc. It needs its native module, which Expo Go does not
 * have: there `callsSupported()` is false and the app says so instead of crashing. Build a
 * development build (`npx expo run:android` / `run:ios`, or EAS) to call from a phone.
 *
 * The call screen is written against the browser's WebRTC API; react-native-webrtc implements
 * the same API, so this file only adapts media capture and the video view.
 */
let rtc: typeof WebRTC | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  rtc = require('react-native-webrtc') as typeof WebRTC;
} catch {
  rtc = null; // Expo Go, or a build made before react-native-webrtc was added
}
// Earpiece or speaker. Optional like WebRTC: missing in Expo Go and in older builds.
let incall: typeof InCallManagerT | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  incall = (require('react-native-incall-manager') as { default: typeof InCallManagerT }).default;
} catch {
  incall = null;
}

/** The phone app can always chat; only the web app is locked in production. */
export const webLocked = false;
export const callsSupported = () => !!rtc;
/**
 * Video needs the face check (modules/call-guard): Android builds that include it. Elsewhere
 * (iPhone for now, Expo Go, older builds) calls are voice only.
 */
export const canVideo = () => !!rtc && guardAvailable;

/** Calls cb with why the camera picture is black (or null) now and whenever it changes. */
export const watchGuard = (cb: (r: GuardReason | null) => void) => {
  cb(guardReason());
  const sub = onGuardChange(cb);
  return () => sub.remove();
};

export const getMedia = async (video: boolean): Promise<MediaStream> => {
  // Never a camera without the face check, which runs on every frame before it is shown or sent.
  const withVideo = video && guardAvailable;
  const stream = await rtc!.mediaDevices.getUserMedia({ audio: true, video: withVideo ? { facingMode: 'user' } : false });
  if (withVideo) for (const t of stream.getVideoTracks()) t._setVideoEffects([GUARD_EFFECT]);
  return stream as unknown as MediaStream;
};

export const newPeer = (config: RTCConfiguration) => new rtc!.RTCPeerConnection(config as never) as unknown as RTCPeerConnection;

/** react-native-webrtc rejects with a plain Error when permission is refused or there is no device. */
export const isMediaError = (e: unknown) => e instanceof Error && /permission|denied|notallowed|notfound|device/i.test(`${e.name} ${e.message}`);

// The JS loads even without the native side (Expo Go), so check the native module itself.
export const canSwitchSpeaker = !!incall && !!NativeModules.InCallManager;

/**
 * Keeps the screen on and puts the phone in call mode: voice calls start on the earpiece
 * (with the proximity sensor turning the screen off at your ear), video calls on the speaker.
 */
export const startCallAudio = (video: boolean) => {
  void activateKeepAwakeAsync('call').catch(() => {});
  try { incall?.start({ media: video ? 'video' : 'audio' }); incall?.setForceSpeakerphoneOn(video); } catch { /* audio still plays */ }
};
export const stopCallAudio = () => {
  void deactivateKeepAwake('call').catch(() => {});
  try { incall?.stop(); } catch { /* already stopped */ }
};
export const setSpeaker = (on: boolean) => { try { incall?.setForceSpeakerphoneOn(on); } catch { /* keep the current route */ } };

export interface VideoProps { stream: MediaStream | null; mirrored?: boolean; muted?: boolean; style: object }

/** RTCView draws a stream from its URL. Audio plays on its own, so a voice call needs no view. */
export function Video({ stream, mirrored, style }: VideoProps) {
  if (!rtc || !stream) return null;
  const url = (stream as unknown as WebRTC.MediaStream).toURL();
  return createElement(rtc.RTCView, { streamURL: url, mirror: mirrored, objectFit: 'cover', zOrder: mirrored ? 1 : 0, style });
}
