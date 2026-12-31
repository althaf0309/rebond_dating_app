import { requireOptionalNativeModule } from 'expo';

/**
 * Why the camera picture is blacked out, or null while it may be sent:
 * STARTING (checking the first frames), NO_FACE, TOO_FAR (face too small: the body is in view),
 * MANY_FACES (a second person or a mirror), DEVICE (a phone held up to the camera),
 * UNAVAILABLE (the check can't run, so video stays off).
 */
export type GuardReason = 'STARTING' | 'NO_FACE' | 'TOO_FAR' | 'MANY_FACES' | 'DEVICE' | 'UNAVAILABLE';

interface Native {
  reason(): GuardReason | null;
  addListener(event: 'onChange', cb: (e: { reason: GuardReason | null }) => void): { remove(): void };
}

/**
 * The Android face check for video calls (Kotlin, in ./android). It runs as a react-native-webrtc
 * video effect, so a blocked picture is black before it is shown or sent. Missing in Expo Go, in
 * builds made before it was added, and on iPhone for now: there video calls are not offered.
 */
const native = requireOptionalNativeModule<Native>('CallGuard');

export const guardAvailable = !!native;
/** The effect name to pass to a camera track's _setVideoEffects. */
export const GUARD_EFFECT = 'callGuard';
export const guardReason = (): GuardReason | null => (native ? native.reason() : 'UNAVAILABLE');
export const onGuardChange = (cb: (reason: GuardReason | null) => void) => native?.addListener('onChange', (e) => cb(e.reason)) ?? { remove() {} };
