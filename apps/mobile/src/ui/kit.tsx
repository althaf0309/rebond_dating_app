import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleProp, StyleSheet, Switch, Text, TextInput,
  TextInputProps, TextProps, View, ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../lib/api';
import { hasKey, useI18n } from '../lib/i18n';
import { font, fontFor, useTheme } from '../lib/theme';

export type IconName = keyof typeof Ionicons.glyphMap;

const sizes = {
  // Plus Jakarta is wider than the old Anek, so the same size reads a step bigger: these are a step down.
  display: { fontFamily: font.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.4 }, title: { fontFamily: font.bold, fontSize: 20, lineHeight: 27, letterSpacing: -0.2 },
  answer: { fontFamily: font.answer, fontSize: 26, lineHeight: 32, letterSpacing: -0.2 },
  strong: { fontFamily: font.medium, fontSize: 16, lineHeight: 23 }, body: { fontFamily: font.body, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: font.body, fontSize: 14, lineHeight: 20 },
};
export function Txt({ kind = 'body', color, style, ...p }: TextProps & { kind?: keyof typeof sizes; color?: string }) {
  const c = useTheme(), { lang } = useI18n();
  const size = sizes[kind];
  // Malayalam letters stack above and below the line, so they need taller lines than Latin.
  const ml = lang === 'ml' && { lineHeight: Math.round(size.lineHeight * 1.22), letterSpacing: 0 };
  // Whatever font the style asks for, drawn in the language's version of it.
  const family = fontFor(StyleSheet.flatten(style)?.fontFamily ?? size.fontFamily, lang);
  return <Text accessibilityRole={kind === 'display' ? 'header' : undefined} {...p} style={[size, ml, { color: color ?? c.text }, style, { fontFamily: family }]} />;
}

type ButtonKind = 'primary' | 'sky' | 'quiet' | 'plain' | 'danger';
export function Button({ label, onPress, kind = 'primary', busy, disabled, icon, style }: {
  label: string; onPress: () => void; kind?: ButtonKind; busy?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  const look = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary }, sky: { bg: c.sky, fg: c.onSky, border: c.sky },
    quiet: { bg: 'transparent', fg: c.text, border: c.edge }, plain: { bg: 'transparent', fg: c.text, border: 'transparent' },
    danger: { bg: 'transparent', fg: c.danger, border: c.danger },
  }[kind];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.button, { backgroundColor: look.bg, borderColor: look.border, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, style]}>
      {busy ? <ActivityIndicator color={look.fg} /> : <>{icon && <Ionicons name={icon} size={20} color={look.fg} />}<Txt kind="strong" color={look.fg} style={{ textAlign: 'center', flexShrink: 1 }}>{label}</Txt></>}
    </Pressable>
  );
}

/** plain: icon alone. sky: likes and send. outline: Pass. solid: on top of a photo. */
export function IconButton({ name, label, onPress, tone = 'plain', size = 44, disabled, style }: {
  name: IconName; label: string; onPress: () => void; tone?: 'plain' | 'sky' | 'outline' | 'solid'; size?: number; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  const look = {
    plain: { bg: 'transparent', fg: c.text, border: 'transparent' }, sky: { bg: c.sky, fg: c.onSky, border: c.sky },
    outline: { bg: c.bg, fg: c.text, border: c.edge }, solid: { bg: c.primary, fg: c.onPrimary, border: c.primary },
  }[tone];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [s.icon, { width: size, height: size, borderRadius: size / 2, backgroundColor: look.bg, borderColor: look.border, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, style]}>
      <Ionicons name={name} size={Math.round(size * 0.46)} color={look.fg} />
    </Pressable>
  );
}

/** The like button on photos and answers. On a photo it gets a white ring so it reads against any picture. */
export function LikeButton({ label, onPress, onPhoto }: { label: string; onPress: () => void; onPhoto?: boolean }) {
  return <IconButton tone="sky" name="heart-outline" size={onPhoto ? 58 : 52} label={label} onPress={onPress} style={onPhoto && { borderWidth: 3, borderColor: '#FFFFFF' }} />;
}

export function Field({ label, note, style, ...p }: TextInputProps & { label: string; note?: string }) {
  const c = useTheme(), { lang } = useI18n();
  return (
    <View style={{ gap: 8 }}>
      <Txt kind="strong">{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.soft} selectionColor={c.accent} {...p}
        style={[sizes.body, s.input, { color: c.text, backgroundColor: c.bg, borderColor: c.edge }, p.multiline && { minHeight: 104, textAlignVertical: 'top' }, style, { fontFamily: fontFor(StyleSheet.flatten(style)?.fontFamily ?? font.body, lang) }]} />
      {note && <Txt kind="small" color={c.soft}>{note}</Txt>}
    </View>
  );
}

interface Option { id: string; en: string; ml: string }
export function Chips<T extends string>({ label, note, options, value, onChange, max = 1 }: {
  label?: string; note?: string; options: readonly (Option & { id: T })[]; value: T[]; onChange: (v: T[]) => void; max?: number;
}) {
  const c = useTheme(), { lang } = useI18n();
  const toggle = (id: T) => {
    if (max === 1) onChange([id]);
    else if (value.includes(id)) onChange(value.filter((v) => v !== id));
    else if (value.length < max) onChange([...value, id]);
  };
  return (
    <View style={{ gap: 10 }}>
      {label && <Txt kind="strong">{label}</Txt>}
      <View style={s.chips} accessibilityLabel={label}>
        {options.map((o) => {
          const on = value.includes(o.id);
          return (
            <Pressable key={o.id} onPress={() => toggle(o.id)} accessibilityRole={max === 1 ? 'radio' : 'checkbox'} accessibilityLabel={o[lang]} accessibilityState={{ checked: on }}
              style={[s.chip, { backgroundColor: on ? c.primary : c.bg, borderColor: on ? c.primary : c.edge }]}>
              <Txt kind="strong" color={on ? c.onPrimary : c.text} style={{ fontSize: 16 }}>{o[lang]}</Txt>
            </Pressable>
          );
        })}
      </View>
      {note && <Txt kind="small" color={c.soft}>{note}</Txt>}
    </View>
  );
}

/** Onboarding progress as a row of bars, filled in sky up to the current step. */
export function Steps({ n, total }: { n: number; total: number }) {
  const c = useTheme(), { t } = useI18n();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('stepOf', { n, total })} style={{ flexDirection: 'row', gap: 6 }}>
      {Array.from({ length: total }, (_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i < n ? c.sky : c.line }} />)}
    </View>
  );
}

/** A bordered group of rows, like the design's settings and profile lists. */
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  return <View style={[{ backgroundColor: c.card, borderRadius: 20, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }, style]}>{children}</View>;
}
export function ListRow({ text, note, value, icon, onPress, first }: { text: string; note?: string; value?: string; icon?: IconName; onPress?: () => void; first?: boolean }) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress}
      style={({ pressed }) => [row, { minHeight: 58, paddingHorizontal: 18, borderTopWidth: first ? 0 : 1, borderColor: c.line, opacity: pressed ? 0.7 : 1 }]}>
      {icon && <Ionicons name={icon} size={20} color={c.text} />}
      <View style={{ flex: 1, paddingVertical: 8 }}><Txt kind="strong">{text}</Txt>{note && <Txt kind="small" color={c.accent} style={{ fontFamily: font.medium }}>{note}</Txt>}</View>
      {value && <Txt color={c.soft} numberOfLines={1} style={{ maxWidth: '50%', textAlign: 'right' }}>{value}</Txt>}{onPress && <Ionicons name="chevron-forward" size={18} color={c.text} />}
    </Pressable>
  );
}

/** A setting that turns on and off, with an optional note under its name. */
export function SwitchRow({ text, note, value, onChange, disabled, first }: { text: string; note?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; first?: boolean }) {
  const c = useTheme();
  return (
    <View style={[row, { minHeight: 58, paddingHorizontal: 18, paddingVertical: 10, borderTopWidth: first ? 0 : 1, borderColor: c.line }]}>
      <View style={{ flex: 1 }}><Txt kind="strong">{text}</Txt>{note && <Txt kind="small" color={c.soft}>{note}</Txt>}</View>
      <Switch accessibilityLabel={text} disabled={disabled} value={value} onValueChange={onChange} trackColor={{ true: c.sky, false: c.edge }} thumbColor={value ? c.accent : '#FFFFFF'}
        {...({ activeThumbColor: c.accent } as object) /* react-native-web reads the thumb colour when on from here */} />
    </View>
  );
}
/** The heading above a group of rows. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View style={{ gap: 10 }}><Txt kind="title">{title}</Txt><Card>{children}</Card></View>;
}

/** Scrolling page with an optional footer that stays above the keyboard. */
export function Page({ children, footer, top = true }: { children: ReactNode; footer?: ReactNode; top?: boolean }) {
  const c = useTheme(), i = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.page, { paddingTop: (top ? i.top : 0) + 20, paddingBottom: footer ? 24 : i.bottom + 32 }]}>{children}</ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: i.bottom + 16 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const c = useTheme(), i = useSafeAreaInsets(), { t } = useI18n();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel={t('close')} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: '#0B0D10A6' }]} />
        <ScrollView style={[s.sheet, { backgroundColor: c.card }]} contentContainerStyle={{ padding: 24, gap: 14, paddingBottom: i.bottom + 24 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Loading() {
  const c = useTheme();
  return <View style={[s.center, { backgroundColor: c.bg }]}><ActivityIndicator size="large" color={c.text} /></View>;
}
export function Notice({ icon, title, body, children, inSheet }: { inSheet?: boolean; icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const c = useTheme();
  return (
    <View style={[s.center, inSheet ? { padding: 0 } : { backgroundColor: c.bg }]}>
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', marginBottom: 4 }}>
        <Ionicons name={icon} size={40} color={c.text} />
      </View>
      <Txt kind="title" style={{ textAlign: 'center' }}>{title}</Txt>
      {body && <Txt color={c.soft} style={{ textAlign: 'center', maxWidth: 340 }}>{body}</Txt>}
      {children && <View style={{ gap: 12, alignSelf: 'stretch', maxWidth: 340, width: '100%', marginHorizontal: 'auto', marginTop: 8 }}>{children}</View>}
    </View>
  );
}
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return <Notice icon="cloud-offline-outline" title={t('loadFailed')}><Button label={t('retry')} onPress={onRetry} /></Notice>;
}

export function useErrorText() {
  const { t } = useI18n();
  return useCallback((e: unknown) => {
    if (!(e instanceof ApiError)) return t('loadFailed');
    if (e.code === 'OFFLINE') return t('offline');
    const key = `err${e.code}`;
    return hasKey(key) ? t(key) : e.message;
  }, [t]);
}

const ToastCtx = createContext<(message: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const c = useTheme(), i = useSafeAreaInsets();
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((m: string) => { clearTimeout(timer.current); setText(m); timer.current = setTimeout(() => setText(null), 4000); }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {text && <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[s.toast, { top: i.top + 12, backgroundColor: c.primary }]}><Txt color={c.onPrimary}>{text}</Txt></View>}
    </ToastCtx.Provider>
  );
}

/** Runs an async action with a busy flag, reporting failures in a toast. Resolves to true on success. */
export function useAction() {
  const [busy, setBusy] = useState(false), toast = useToast(), errorText = useErrorText();
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); return true; } catch (e) { toast(errorText(e)); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}

export const row: StyleProp<ViewStyle> = { flexDirection: 'row', alignItems: 'center', gap: 12 };
const s = StyleSheet.create({
  button: { minHeight: 56, borderRadius: 28, borderWidth: 1.5, paddingHorizontal: 24, paddingVertical: 12, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  icon: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  input: { minHeight: 56, borderRadius: 16, borderWidth: 1.5, paddingHorizontal: 16, paddingVertical: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, borderRadius: 22, borderWidth: 1.5, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  page: { padding: 20, gap: 24, width: '100%', maxWidth: 560, alignSelf: 'center' },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 8, width: '100%', maxWidth: 560, alignSelf: 'center' },
  sheet: { flexGrow: 0, borderTopLeftRadius: 24, borderTopRightRadius: 24, width: '100%', maxWidth: 560, alignSelf: 'center', maxHeight: '88%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  toast: { position: 'absolute', left: 16, right: 16, maxWidth: 528, marginHorizontal: 'auto', padding: 16, borderRadius: 16 },
});
