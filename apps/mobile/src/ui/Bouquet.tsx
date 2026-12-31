import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Modal, Platform, Pressable, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BouquetNote, Gender } from '@app/shared';
import { api } from '../lib/api';
import { useSocket } from '../lib/data';
import { useI18n } from '../lib/i18n';
import { navRef } from '../lib/nav';
import { Button, Txt } from './kit';

/*
 * The bouquet proposal: a black pencil sketch that draws itself, line by line, of someone kneeling
 * with a bouquet held out. A man sending it is drawn as a man, a woman as a woman. The flowers and
 * a heart take colour at the end. The sender sees it when they send one; the person it is for sees
 * it when it arrives (or the next time they open the app), then goes to Likes.
 */

type Line = { d: string; from: number; to: number; fill?: string };
const INK = '#1F1D22', ROSE = '#E2577D', PEACH = '#F49A6C', SKY = '#5BB8EC', LEAF = '#6FAF7B';
const DRAW_MS = 3600, BLOOM_MS = 900, AUTO_CLOSE_MS = 7500;

// Drawn on a 360 x 440 page, facing right. `from`/`to` are when each line is drawn, 0 to 1.
const SHARED: Line[] = [
  { d: 'M30 392 C120 386 240 386 330 392', from: 0, to: 0.1 },
  { d: 'M162 132 A30 30 0 1 1 102 132 A30 30 0 1 1 162 132', from: 0.06, to: 0.2 },
  { d: 'M146 127 L146 132', from: 0.2, to: 0.22 },
  { d: 'M139 146 Q147 151 154 143', from: 0.21, to: 0.25 },
  { d: 'M132 162 L136 178', from: 0.24, to: 0.27 },
  { d: 'M150 190 C172 206 186 214 198 214 C214 212 226 204 238 194', from: 0.5, to: 0.6 },
  { d: 'M124 196 C150 226 176 232 200 226 C214 222 226 212 236 200', from: 0.55, to: 0.64 },
  { d: 'M244 196 A7 7 0 1 1 230 196 A7 7 0 1 1 244 196', from: 0.62, to: 0.66 },
  // The bouquet: paper wrap, stems, leaves, then the flowers.
  { d: 'M232 206 L262 150 L298 168 Z', from: 0.66, to: 0.74 },
  { d: 'M240 196 L268 146', from: 0.72, to: 0.76 }, { d: 'M242 196 L284 152', from: 0.73, to: 0.77 }, { d: 'M238 194 L254 140', from: 0.74, to: 0.78 },
  { d: 'M286 156 Q302 154 308 142 Q292 140 286 156 Z', from: 0.76, to: 0.8, fill: LEAF },
  { d: 'M246 150 Q230 146 224 134 Q240 134 246 150 Z', from: 0.77, to: 0.81, fill: LEAF },
  { d: 'M276 128 A14 14 0 1 1 248 128 A14 14 0 1 1 276 128', from: 0.8, to: 0.86, fill: ROSE },
  { d: 'M301 138 A13 13 0 1 1 275 138 A13 13 0 1 1 301 138', from: 0.82, to: 0.88, fill: PEACH },
  { d: 'M289 110 A13 13 0 1 1 263 110 A13 13 0 1 1 289 110', from: 0.84, to: 0.9, fill: SKY },
  { d: 'M262 118 A12 12 0 1 1 238 118 A12 12 0 1 1 262 118', from: 0.86, to: 0.92, fill: PEACH },
  { d: 'M311 116 A11 11 0 1 1 289 116 A11 11 0 1 1 311 116', from: 0.88, to: 0.94, fill: ROSE },
  { d: 'M258 128 Q262 122 266 128 Q262 134 258 128', from: 0.9, to: 0.95 }, { d: 'M284 138 Q288 132 292 138', from: 0.91, to: 0.96 },
  { d: 'M272 110 Q276 104 280 110', from: 0.92, to: 0.97 },
  { d: 'M300 70 C300 58 316 56 318 68 C320 56 336 58 336 70 C336 84 318 92 318 100 C318 92 300 84 300 70 Z', from: 0.94, to: 1, fill: ROSE },
];
const MAN: Line[] = [
  { d: 'M104 124 C104 96 124 88 140 90 C156 92 166 104 162 124 C152 112 128 106 108 118', from: 0.14, to: 0.22 },
  { d: 'M120 182 C112 220 116 258 128 290', from: 0.27, to: 0.35 },
  { d: 'M150 180 C168 210 170 250 160 290', from: 0.29, to: 0.37 },
  { d: 'M126 290 L162 290', from: 0.36, to: 0.38 },
  { d: 'M132 290 L106 384 L58 388', from: 0.38, to: 0.46 },
  { d: 'M156 292 L214 304 L210 386 L238 390', from: 0.42, to: 0.52 },
];
const WOMAN: Line[] = [
  { d: 'M102 128 C98 92 124 84 140 86 C162 88 170 108 164 132 C170 160 168 186 156 202', from: 0.12, to: 0.22 },
  { d: 'M104 126 C100 160 104 184 114 200', from: 0.16, to: 0.24 },
  { d: 'M122 182 C116 210 120 236 128 252', from: 0.27, to: 0.33 },
  { d: 'M148 180 C160 206 160 232 154 252', from: 0.29, to: 0.35 },
  { d: 'M126 252 L156 252', from: 0.34, to: 0.36 },
  { d: 'M128 252 C110 290 100 320 96 350 C140 362 200 356 236 340 C216 310 180 280 154 252', from: 0.36, to: 0.47 },
  { d: 'M108 356 L104 384 L58 388', from: 0.46, to: 0.5 },
  { d: 'M206 345 L210 386 L238 390', from: 0.48, to: 0.53 },
];
// Anyone else is drawn without hair that reads as either.
const NEUTRAL = MAN.slice(1);

/** About how long a path is: the distance through its points (an arc counts as half a circle). */
function length(d: string) {
  const parts = d.match(/[MLCQAZ][^MLCQAZ]*/g) ?? [];
  let x = 0, y = 0, sx = 0, sy = 0, total = 0;
  for (const p of parts) {
    const cmd = p[0], n = (p.slice(1).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (cmd === 'Z') { total += Math.hypot(sx - x, sy - y); continue; }
    if (cmd === 'A') { total += Math.PI * n[0]!; x = n[5]!; y = n[6]!; continue; }
    for (let i = 0; i + 1 < n.length; i += 2) {
      if (cmd !== 'M') total += Math.hypot(n[i]! - x, n[i + 1]! - y);
      x = n[i]!; y = n[i + 1]!;
      if (cmd === 'M') { sx = x; sy = y; }
    }
  }
  return Math.ceil(total * 1.1) + 4;
}

/** Time since `show` began, in ms: each show starts from 0. With reduce motion it is shown finished. */
function useClock(show: object | null, skip: boolean) {
  const [at, setAt] = useState<{ of: object | null; ms: number }>({ of: null, ms: 0 });
  useEffect(() => {
    if (!show || skip) return;
    const start = Date.now();
    let frame = 0;
    const tick = () => { const ms = Date.now() - start; setAt({ of: show, ms }); if (ms < DRAW_MS + BLOOM_MS) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [show, skip]);
  if (!show) return 0;
  return skip ? DRAW_MS + BLOOM_MS : at.of === show ? at.ms : 0;
}

export function ProposalSketch({ gender, ms }: { gender: Gender; ms: number }) {
  const lines = [...SHARED.slice(0, 5), ...(gender === 'WOMAN' ? WOMAN : gender === 'MAN' ? MAN : NEUTRAL), ...SHARED.slice(5)];
  const t = Math.min(1, ms / DRAW_MS), bloom = Math.max(0, Math.min(1, (ms - DRAW_MS) / BLOOM_MS));
  const stroke = (l: Line, offset: boolean) => {
    const L = length(l.d), p = Math.max(0, Math.min(1, (t - l.from) / (l.to - l.from)));
    if (p === 0) return null;
    return (
      <Path d={l.d} stroke={INK} strokeWidth={offset ? 1.4 : 3} strokeOpacity={offset ? 0.35 : 1} strokeLinecap="round" strokeLinejoin="round"
        fill={l.fill && !offset ? l.fill : 'none'} fillOpacity={l.fill ? bloom * 0.9 : 0} strokeDasharray={[L, L]} strokeDashoffset={L * (1 - p)} />
    );
  };
  return (
    <Svg viewBox="0 0 360 440" width="100%" height="100%" accessible={false}>
      {/* A second, lighter pass a little off the first, like a pencil going over the line again. */}
      <G transform="translate(1.6 1.1)">{lines.map((l, i) => <G key={`o${i}`}>{stroke(l, true)}</G>)}</G>
      {lines.map((l, i) => <G key={i}>{stroke(l, false)}</G>)}
    </Svg>
  );
}

type Show = { mode: 'sent' | 'received'; name: string; gender: Gender; more?: number; onDone?: () => void };
const Ctx = createContext<(s: Show) => void>(() => {});
/** Plays the proposal animation full screen. */
export const useBouquetShow = () => useContext(Ctx);

/** Shows bouquets as they arrive and any that came while the app was closed. Lives inside the NavigationContainer. */
export function BouquetProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n(), i = useSafeAreaInsets(), socket = useSocket(), client = useQueryClient();
  const [queue, setQueue] = useState<Show[]>([]), [reduce, setReduce] = useState(false);
  const show = useCallback((s: Show) => setQueue((q) => [...q, s]), []);
  const current = queue[0] ?? null;
  const ms = useClock(current, reduce);
  useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {}); }, []);

  const received = useCallback((list: BouquetNote[]) => {
    if (!list.length) return;
    const first = list[0]!;
    show({
      mode: 'received', name: first.name, gender: first.gender, more: list.length - 1,
      onDone: () => {
        void api('POST', '/likes/bouquets/seen').catch(() => {});
        void client.invalidateQueries({ queryKey: ['incoming'] });
        if (navRef.isReady()) navRef.navigate('Tabs', { screen: 'Likes' });
      },
    });
  }, [show, client]);

  // Any that arrived while the app was closed, once per start.
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    void api<BouquetNote[]>('GET', '/likes/bouquets').then(received).catch(() => {});
  }, [received]);
  useEffect(() => {
    if (!socket) return;
    const on = (b: BouquetNote) => received([b]);
    socket.on('bouquet:new', on);
    return () => { socket.off('bouquet:new', on); };
  }, [socket, received]);

  // Once per animation, whether it ends by the button, a tap, the back button or the timer.
  const shown = useRef(current);
  useEffect(() => { shown.current = current; }, [current]);
  const handled = useRef(new WeakSet<Show>());
  const done = useCallback(() => {
    const s = shown.current;
    if (!s || handled.current.has(s)) return;
    handled.current.add(s);
    setQueue((q) => (q[0] === s ? q.slice(1) : q));
    s.onDone?.();
  }, []);
  // Moves on by itself a little after the drawing finishes.
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(done, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [current, done]);

  const finished = ms >= DRAW_MS;
  const title = !current ? '' : current.mode === 'sent' ? t('bouquetSentTo', { name: current.name })
    : current.more ? t('bouquetsFrom', { name: current.name, n: current.more }) : t('bouquetFrom', { name: current.name });
  return (
    <Ctx.Provider value={show}>
      {children}
      {/* On the web a modal stacks by when it mounted, so mount this one only when it plays: it must cover any open sheet. */}
      {(current || Platform.OS !== 'web') && <Modal visible={!!current} animationType="fade" statusBarTranslucent onRequestClose={done}>
        <Pressable onPress={finished ? done : undefined}
          style={{ flex: 1, backgroundColor: '#FFFFFF', paddingTop: i.top + 24, paddingBottom: i.bottom + 28, paddingHorizontal: 24, alignItems: 'center' }}>
          <View style={{ flex: 1, width: '100%', maxWidth: 460 }}>{current && <ProposalSketch gender={current.gender} ms={ms} />}</View>
          <View accessibilityLiveRegion="polite" style={{ gap: 8, alignItems: 'center', opacity: finished ? 1 : 0, minHeight: 130, width: '100%', maxWidth: 460 }}>
            <Txt kind="display" color={INK} style={{ textAlign: 'center' }}>{title}</Txt>
            <Txt color="#55525C" style={{ textAlign: 'center' }}>{current?.mode === 'sent' ? t('bouquetSentNote') : t('bouquetFromNote')}</Txt>
            <Button kind="sky" label={current?.mode === 'sent' ? t('next') : t('seeBouquet')} onPress={done} style={{ alignSelf: 'stretch', marginTop: 6 }} />
          </View>
        </Pressable>
      </Modal>}
    </Ctx.Provider>
  );
}
