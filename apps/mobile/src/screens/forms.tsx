import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';
import { DISTRICTS, dobSchema, GENDERS, INTENTIONS, INTERESTS, LANGUAGES, LIMITS, Me, PHOTO_REJECT_REASONS, PROMPTS } from '@app/shared';
import { api, mediaUrl } from '../lib/api';
import { label as nameIn, useI18n } from '../lib/i18n';
import { pickPhoto } from '../lib/photo';
import { useTheme } from '../lib/theme';
import { Button, Chips, Field, IconButton, Page, row, Steps, Txt, useAction, useToast } from '../ui/kit';

/** The same forms serve onboarding ("Continue") and later edits ("Save"). */
export interface FormProps { me: Me; onDone: () => void; submitLabel: string; step?: { n: number; total: number } }

function useSave() {
  const client = useQueryClient(), action = useAction();
  const save = (fn: () => Promise<Me>, onDone?: () => void) => action.run(async () => {
    client.setQueryData(['me'], await fn());
    void client.invalidateQueries({ queryKey: ['discover'] });
    onDone?.();
  });
  return { save, busy: action.busy };
}
function Head({ step, title, note }: { step?: FormProps['step']; title: string; note?: string }) {
  const c = useTheme();
  return <View style={{ gap: 10 }}>{step && <View style={{ marginBottom: 14 }}><Steps {...step} /></View>}<Txt kind="display">{title}</Txt>{note && <Txt color={c.soft}>{note}</Txt>}</View>;
}

export function DobForm({ onDone, submitLabel, step }: FormProps) {
  const { t } = useI18n(), { save, busy } = useSave(), toast = useToast();
  const [d, setD] = useState(''), [m, setM] = useState(''), [y, setY] = useState('');
  const submit = () => {
    const dateOfBirth = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    if (!dobSchema.safeParse(dateOfBirth).success) return toast(t('dobInvalid'));
    void save(() => api<Me>('PUT', '/me/date-of-birth', { dateOfBirth }), onDone);
  };
  const part = (label: string, value: string, set: (v: string) => void, len: number, hint: string) => (
    <View style={{ flex: len === 4 ? 1.4 : 1 }}><Field label={label} value={value} onChangeText={(v) => set(v.replace(/\D/g, ''))} placeholder={hint} keyboardType="number-pad" maxLength={len} style={{ minWidth: 0, width: '100%' }} /></View>
  );
  return (
    <Page footer={<Button label={submitLabel} busy={busy} disabled={!d || !m || y.length !== 4} onPress={submit} />}>
      <Head step={step} title={t('dobTitle')} note={t('dobNote')} />
      <View style={row}>{part(t('day'), d, setD, 2, '14')}{part(t('month'), m, setM, 2, '08')}{part(t('year'), y, setY, 4, '1998')}</View>
    </Page>
  );
}

export function BasicsForm({ me, onDone, submitLabel, step }: FormProps) {
  const { t } = useI18n(), { save, busy } = useSave();
  const [f, set] = useState({ name: me.name ?? '', gender: me.gender, districtId: me.districtId, intention: me.intention, languages: me.languages, interests: me.interests, bio: me.bio });
  const ok = f.name.trim() && f.gender && f.districtId && f.intention && f.languages.length;
  return (
    <Page top={!!step} footer={<Button label={submitLabel} busy={busy} disabled={!ok} onPress={() => void save(() => api<Me>('PATCH', '/me/profile', f), onDone)} />}>
      <Head step={step} title={t('basicsTitle')} />
      <Field label={t('name')} value={f.name} onChangeText={(name) => set({ ...f, name })} maxLength={LIMITS.name} autoComplete="given-name" />
      <Chips label={t('gender')} options={GENDERS} value={f.gender ? [f.gender] : []} onChange={([gender]) => set({ ...f, gender })} />
      <Chips label={t('intention')} options={INTENTIONS} value={f.intention ? [f.intention] : []} onChange={([intention]) => set({ ...f, intention })} />
      <Chips label={t('district')} note={t('districtNote')} options={DISTRICTS} value={f.districtId ? [f.districtId] : []} onChange={([districtId]) => set({ ...f, districtId })} />
      <Chips label={t('languages')} options={LANGUAGES} max={LANGUAGES.length} value={f.languages} onChange={(languages) => set({ ...f, languages })} />
      <Chips label={t('interests')} options={INTERESTS} max={8} value={f.interests} onChange={(interests) => set({ ...f, interests })} />
      <Field label={t('bio')} value={f.bio} onChangeText={(bio) => set({ ...f, bio })} maxLength={LIMITS.bio} multiline />
    </Page>
  );
}

const DISTANCES = [25, 50, 100, 200, LIMITS.maxDistanceKm];
export function PreferencesForm({ me, onDone, submitLabel, step }: FormProps) {
  const { t } = useI18n(), { save, busy } = useSave(), p = me.preferences, age = me.age ?? 25;
  const [interestedIn, setIn] = useState(p?.interestedIn ?? []);
  const [min, setMin] = useState(String(p?.minAge ?? Math.max(LIMITS.minAge, age - 5))), [max, setMax] = useState(String(p?.maxAge ?? Math.min(LIMITS.maxAge, age + 5)));
  const [km, setKm] = useState<number>(p?.maxDistanceKm ?? 100);
  const lo = Number(min), hi = Number(max), ok = interestedIn.length > 0 && lo >= LIMITS.minAge && hi <= LIMITS.maxAge && lo <= hi;
  const options = [...new Set([...DISTANCES, km])].sort((a, b) => a - b)
    .map((n) => { const l = n >= LIMITS.maxDistanceKm ? t('allKerala') : t('km', { n }); return { id: String(n), en: l, ml: l }; });
  const num = (label: string, v: string, set: (x: string) => void) => (
    <View style={{ flex: 1 }}><Field label={label} value={v} onChangeText={(x) => set(x.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={2} style={{ minWidth: 0, width: '100%' }} /></View>
  );
  return (
    <Page top={!!step} footer={<Button label={submitLabel} busy={busy} disabled={!ok} onPress={() => void save(() => api<Me>('PUT', '/me/preferences', { interestedIn, minAge: lo, maxAge: hi, maxDistanceKm: km }), onDone)} />}>
      <Head step={step} title={t('prefsTitle')} />
      <Chips label={t('interestedIn')} options={GENDERS} max={GENDERS.length} value={interestedIn} onChange={setIn} />
      <View style={{ gap: 8 }}><Txt kind="title">{t('ageRange')}</Txt><View style={row}>{num(t('from'), min, setMin)}{num(t('to'), max, setMax)}</View></View>
      <Chips label={t('distance')} options={options} value={[String(km)]} onChange={([v]) => setKm(Number(v))} />
    </Page>
  );
}

export function PhotosForm({ me, onDone, submitLabel, step }: FormProps) {
  const { t, lang } = useI18n(), c = useTheme(), { save, busy } = useSave();
  const add = () => void save(async () => {
    const form = await pickPhoto();
    return form ? api<Me>('POST', '/me/photos', form) : me;
  });
  const makeMain = (id: string) => void save(() => api<Me>('PUT', '/me/photos/order', { photoIds: [id, ...me.photos.map((p) => p.id).filter((x) => x !== id)] }));
  const usable = me.photos.filter((p) => p.status !== 'REJECTED');
  return (
    <Page top={!!step} footer={<Button label={submitLabel} disabled={!usable.length || busy} onPress={onDone} />}>
      <Head step={step} title={t('photosTitle')} note={t('photosNote')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {me.photos.map((p, i) => (
          <View key={p.id} style={{ width: '47%', gap: 6 }}><View style={{ aspectRatio: 4 / 5, borderRadius: 20, overflow: 'hidden', backgroundColor: c.raised }}>
            <Image source={{ uri: mediaUrl(p.url), cacheKey: p.id }} style={{ flex: 1, opacity: p.status === 'REJECTED' ? 0.35 : 1 }} contentFit="cover" />
            <View style={{ position: 'absolute', bottom: 8, right: 8, left: 8, flexDirection: 'row', justifyContent: 'space-between' }}>
              {p.status === 'REJECTED' ? <View /> : i === 0 ? <View style={{ backgroundColor: c.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4, alignSelf: 'center' }}><Txt kind="small" color={c.onPrimary}>{t('main')}</Txt></View>
                : <IconButton tone="solid" size={40} name="star-outline" label={t('makeMain')} disabled={busy} onPress={() => makeMain(p.id)} />}
              {(p.status === 'REJECTED' || usable.length > 1) && <IconButton tone="solid" size={40} name="trash-outline" label={t('removePhoto')} disabled={busy} onPress={() => void save(() => api<Me>('DELETE', `/me/photos/${p.id}`))} />}
            </View>
          </View>
            {p.status !== 'APPROVED' && <Txt kind="small" color={p.status === 'REJECTED' ? c.danger : c.soft}>{p.status === 'REJECTED' ? nameIn(PHOTO_REJECT_REASONS, p.rejectReason ?? 'OTHER', lang) : t('photoPending')}</Txt>}
          </View>
        ))}
        {me.photos.length < LIMITS.maxPhotos && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('addPhoto')} disabled={busy} onPress={add}
            style={{ width: '47%', aspectRatio: 4 / 5, borderRadius: 20, borderWidth: 2, borderStyle: 'dashed', borderColor: c.edge, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}>
            <Txt kind="display">+</Txt><Txt kind="strong">{t('addPhoto')}</Txt>
          </Pressable>
        )}
      </View>
    </Page>
  );
}

export function PromptsForm({ me, onDone, submitLabel, step }: FormProps) {
  const { t, lang } = useI18n(), { save, busy } = useSave();
  const [answers, set] = useState<Record<string, string>>(() => Object.fromEntries(me.prompts.map((p) => [p.promptId, p.answer])));
  const chosen = PROMPTS.filter((p) => p.id in answers);
  const prompts = chosen.map((p) => ({ promptId: p.id, answer: answers[p.id].trim() }));
  const ok = prompts.length > 0 && prompts.every((p) => p.answer);
  return (
    <Page top={!!step} footer={<Button label={submitLabel} busy={busy} disabled={!ok} onPress={() => void save(() => api<Me>('PUT', '/me/prompts', { prompts }), onDone)} />}>
      <Head step={step} title={t('promptsTitle')} />
      <Chips label={t('promptsNote')} options={PROMPTS} max={LIMITS.maxPrompts} value={chosen.map((p) => p.id)} onChange={(ids) => set(Object.fromEntries(ids.map((id) => [id, answers[id] ?? ''])))} />
      {chosen.map((p) => (
        <Field key={p.id} label={p[lang]} placeholder={t('answerHint')} value={answers[p.id]} onChangeText={(v) => set({ ...answers, [p.id]: v })} maxLength={LIMITS.promptAnswer} multiline />
      ))}
    </Page>
  );
}
