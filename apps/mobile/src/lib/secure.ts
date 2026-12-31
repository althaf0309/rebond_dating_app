import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

/**
 * Keeps chats and calls off screenshots and screen recordings while `on`:
 * - Android blocks both (FLAG_SECURE). A Modal copies the flag only when it opens, so turn this on
 *   before showing one (the call screen does).
 * - iPhone blacks out recordings, but can only report screenshots: see useSecureScreen.
 * - Browsers can block nothing, which is why the production web app has no chat or calls.
 * Each key is counted separately, so the chat and the call screen can both hold it.
 */
export async function secureScreen(key: string, on: boolean) {
  if (Platform.OS === 'web') return;
  try {
    if (on) await ScreenCapture.preventScreenCaptureAsync(key); else await ScreenCapture.allowScreenCaptureAsync(key);
  } catch { /* Expo Go or an older build without the module: nothing to hold */ }
}

/** Secure while mounted. On iPhone, onScreenshot runs when one is taken (to tell the other person). */
export function useSecureScreen(key: string, onScreenshot?: () => void, active = true) {
  const cb = useRef(onScreenshot);
  useEffect(() => { cb.current = onScreenshot; }, [onScreenshot]);
  useEffect(() => {
    if (!active) return;
    void secureScreen(key, true);
    let sub: { remove(): void } | null = null;
    if (Platform.OS === 'ios') { try { sub = ScreenCapture.addScreenshotListener(() => cb.current?.()); } catch { sub = null; } }
    return () => { sub?.remove(); void secureScreen(key, false); };
  }, [key, active]);
}
