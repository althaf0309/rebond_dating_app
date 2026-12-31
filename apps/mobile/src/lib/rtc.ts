import { createElement, useEffect, useRef } from 'react';

/**
 * Web calls: the browser's own WebRTC. rtc.native.ts is the phone version, which Metro picks on
 * iOS and Android; both export the same names.
 *
 * The web app is for development: in a production build, chat and calls are phone-app only
 * (browsers can't stop screenshots or screen recording).
 */
export const webLocked = !__DEV__;
export const callsSupported = () => !webLocked && typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
export const canVideo = () => callsSupported();

/** Why the camera picture is black, or null while it may be sent. See modules/call-guard. */
export type GuardReason = 'STARTING' | 'NO_FACE' | 'TOO_FAR' | 'MANY_FACES' | 'DEVICE' | 'UNAVAILABLE';
let reason: GuardReason | null = 'STARTING';
const watchers = new Set<(r: GuardReason | null) => void>();
const setReason = (r: GuardReason | null) => { if (r !== reason) { reason = r; watchers.forEach((w) => w(r)); } };
export const watchGuard = (cb: (r: GuardReason | null) => void) => { cb(reason); watchers.add(cb); return () => { watchers.delete(cb); }; };

// The same checks as the Android module, with MediaPipe's web build.
// Loaded by the browser itself, not bundled: Metro can't bundle the library's own dynamic import.
const MP_LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs';
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const browserImport = new Function('url', 'return import(url)') as (url: string) => Promise<typeof import('@mediapipe/tasks-vision')>;
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const OBJECT_MODEL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
const MIN_FACE_SHARE = 0.25, CLEAR_AFTER = 2, CHECK_MS = 250, FPS = 24;
type Detectors = { face: import('@mediapipe/tasks-vision').FaceDetector; objects: import('@mediapipe/tasks-vision').ObjectDetector };
let detectors: Promise<Detectors> | null = null;
const loadDetectors = () => (detectors ??= (async () => {
  const { FilesetResolver, FaceDetector, ObjectDetector } = await browserImport(MP_LIB);
  const files = await FilesetResolver.forVisionTasks(MP);
  const [face, objects] = await Promise.all([
    FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: FACE_MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', minDetectionConfidence: 0.6 }),
    ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: OBJECT_MODEL, delegate: 'CPU' }, runningMode: 'VIDEO', scoreThreshold: 0.45, maxResults: 3, categoryAllowlist: ['cell phone'] }),
  ]);
  return { face, objects };
})().catch((e: unknown) => { detectors = null; throw e; }));

/**
 * The camera is drawn onto a canvas, and the canvas is what the call sends: a real picture while
 * the check passes, black while it doesn't. It starts black until the first checks pass.
 */
async function guardedVideo(camera: MediaStreamTrack): Promise<MediaStreamTrack> {
  const el = document.createElement('video');
  el.muted = true; el.playsInline = true; el.srcObject = new MediaStream([camera]);
  await el.play();
  const canvas = document.createElement('canvas');
  canvas.width = el.videoWidth || 640; canvas.height = el.videoHeight || 480;
  const ctx = canvas.getContext('2d')!;
  setReason('STARTING');
  let passes = 0, stopped = false, last = 0;
  const draw = setInterval(() => {
    if (reason === null) ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
    else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  }, 1000 / FPS);
  void loadDetectors().then((d) => {
    const check = setInterval(() => {
      if (stopped) return clearInterval(check);
      if (el.readyState < 2) return;
      const now = Math.max(performance.now(), last + 1); last = now;
      const faces = d.face.detectForVideo(el, now).detections;
      const phone = d.objects.detectForVideo(el, now).detections.length > 0;
      const tallest = Math.max(0, ...faces.map((f) => (f.boundingBox?.height ?? 0) / (el.videoHeight || 1)));
      const problem: GuardReason | null = phone ? 'DEVICE' : faces.length > 1 ? 'MANY_FACES' : !faces.length ? 'NO_FACE' : tallest < MIN_FACE_SHARE ? 'TOO_FAR' : null;
      if (problem) { passes = 0; setReason(problem); } else if (++passes >= CLEAR_AFTER) setReason(null);
    }, CHECK_MS);
  }).catch(() => setReason('UNAVAILABLE'));
  const out = canvas.captureStream(FPS).getVideoTracks()[0]!;
  const stop = out.stop.bind(out);
  out.stop = () => { stopped = true; clearInterval(draw); stop(); camera.stop(); el.srcObject = null; };
  return out;
}

export const getMedia = async (video: boolean): Promise<MediaStream> => {
  const media = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user', width: 640, height: 480 } : false });
  if (!video) return media;
  const camera = media.getVideoTracks()[0]!;
  return new MediaStream([...media.getAudioTracks(), await guardedVideo(camera)]);
};

export const newPeer = (config: RTCConfiguration) => new RTCPeerConnection(config);

/** The person said no to the camera or microphone, or there is none. */
export const isMediaError = (e: unknown) => e instanceof DOMException;

/** The browser picks the output itself, so web has no speaker button. */
export const canSwitchSpeaker = false;
export const startCallAudio = (_video: boolean) => {};
export const stopCallAudio = () => {};
export const setSpeaker = (_on: boolean) => {};

export interface VideoProps { stream: MediaStream | null; mirrored?: boolean; muted?: boolean; style: object }

/** A <video> element; react-native-web renders DOM elements passed by name. */
export function Video({ stream, mirrored, muted, style }: VideoProps) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return createElement('video', { ref, autoPlay: true, playsInline: true, muted, style: { objectFit: 'cover', width: '100%', height: '100%', transform: mirrored ? 'scaleX(-1)' : undefined, ...style } });
}
