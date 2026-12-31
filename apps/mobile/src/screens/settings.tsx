import { useState } from 'react';
import { Platform, Pressable, Share, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import {
  CHILDREN, DETAILS, Detail, DISTRICTS, EDUCATION, FAMILY_PLANS, FILTER_KEYS, FILTERS, FilterKey, PAID_FILTERS, PLANS, Filters as FiltersT, GENDERS, HABITS, INTENTIONS, LANGUAGES, LIMITS, Me,
  POLITICS, Preferences, ProfileUpdate, RELATIONSHIP_TYPES, RELIGIONS, Settings as SettingsT,
} from '@app/shared';
import { api } from '../lib/api';
import { useMe } from '../lib/data';
import { Key, label, useI18n } from '../lib/i18n';
import type { Routes, ScreenProps } from '../lib/nav';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../lib/theme';
import { Button, Chips, Field, ListRow, Loading, Page, row, Section, Sheet, SwitchRow, Txt, useAction } from '../ui/kit';

type Option = { id: string; en: string; ml: string };
type List = readonly Option[];

/** Saves a change to the account and puts the answer in the cache, so every screen updates at once. */
function useSaveMe() {
  const client = useQueryClient(), action = useAction();
  const save = (method: 'PATCH' | 'PUT' | 'DELETE', path: string, body?: object) => action.run(async () => {
    client.setQueryData(['me'], await api<Me>(method, path, body));
    for (const key of ['discover', 'standouts', 'incoming']) void client.invalidateQueries({ queryKey: [key] });
  });
  return { save, busy: action.busy };
}

function NumberField({ label: l, value, onChange, max = 3 }: { label: string; value: string; onChange: (v: string) => void; max?: number }) {
  return <View style={{ flex: 1 }}><Field label={l} value={value} onChangeText={(v) => onChange(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={max} style={{ minWidth: 0, width: '100%' }} /></View>;
}

// ---------------------------------------------------------------- Edit profile

type AboutField = 'heightCm' | 'work' | 'intention' | 'relationshipType' | 'children' | 'familyPlans' | 'religion' | 'education' | 'drinking' | 'smoking' | 'politics' | 'languages';
const ABOUT: { field: AboutField; key: Key; list?: List; icon: Parameters<typeof ListRow>[0]['icon'] }[] = [
  { field: 'heightCm', key: 'height', icon: 'resize-outline' },
  { field: 'work', key: 'work', icon: 'briefcase-outline' },
  { field: 'education', key: 'education', list: EDUCATION, icon: 'school-outline' },
  { field: 'intention', key: 'datingIntention', list: INTENTIONS, icon: 'search-outline' },
  { field: 'relationshipType', key: 'relationshipType', list: RELATIONSHIP_TYPES, icon: 'heart-circle-outline' },
  { field: 'children', key: 'children', list: CHILDREN, icon: 'happy-outline' },
  { field: 'familyPlans', key: 'familyPlans', list: FAMILY_PLANS, icon: 'people-outline' },
  { field: 'drinking', key: 'drinking', list: HABITS, icon: 'wine-outline' },
  { field: 'smoking', key: 'smoking', list: HABITS, icon: 'flame-outline' },
  { field: 'religion', key: 'religion', list: RELIGIONS, icon: 'book-outline' },
  { field: 'politics', key: 'politics', list: POLITICS, icon: 'megaphone-outline' },
  { field: 'languages', key: 'languages', list: LANGUAGES, icon: 'language-outline' },
];
const SENSITIVE: AboutField[] = ['religion', 'politics'];

export function EditProfile({ navigation }: ScreenProps<'EditProfile'>) {
  const { t, lang } = useI18n(), { data: me } = useMe();
  const [open, setOpen] = useState<AboutField | null>(null), [detail, setDetail] = useState<Detail | null>(null);
  if (!me) return <Loading />;
  const shown = (f: AboutField): string | undefined => {
    const v = me[f];
    if (f === 'heightCm') return v ? t('cm', { n: v as number }) : t('addValue');
    if (f === 'work') return (v as string | null) || t('addValue');
    const list = ABOUT.find((a) => a.field === f)!.list!;
    if (Array.isArray(v)) return v.map((x) => label(list, x, lang)).join(', ') || t('addValue');
    return v ? label(list, v as string, lang) : t('addValue');
  };
  return (
    <Page top={false}>
      <Section title={t('photosVideos')}>
        <ListRow first icon="eye-outline" text={t('previewRow')} onPress={() => navigation.navigate('PreviewProfile')} />
        <ListRow icon="images-outline" text={t('editPhotos')} value={String(me.photos.length)} onPress={() => navigation.navigate('Edit', { section: 'photos' })} />
        <ListRow icon="chatbox-ellipses-outline" text={t('editPrompts')} value={String(me.prompts.length)} onPress={() => navigation.navigate('Edit', { section: 'prompts' })} />
        <ListRow icon="person-outline" text={t('basicsRow')} onPress={() => navigation.navigate('Edit', { section: 'basics' })} />
      </Section>
      <Section title={t('aboutYou')}>
        {ABOUT.map((a, k) => <ListRow key={a.field} first={k === 0} icon={a.icon} text={t(a.key)} value={shown(a.field)} onPress={() => setOpen(a.field)} />)}
      </Section>
      <Section title={t('moreAboutYou')}>
        {DETAILS.map((d, k) => {
          const v = me.details[d.key];
          return <ListRow key={d.key} first={k === 0} icon={d.icon} text={d[lang]} value={v ? label(d.options, v, lang) : t('addValue')} onPress={() => setDetail(d)} />;
        })}
      </Section>
      <Section title={t('interests')}>
        <ListRow first icon="sparkles-outline" text={t('interests')} value={t('picked', { n: me.interests.length })} onPress={() => navigation.navigate('Edit', { section: 'basics' })} />
      </Section>
      {open && <AboutSheet key={open} me={me} field={open} onClose={() => setOpen(null)} />}
      {detail && <DetailSheet key={detail.key} me={me} detail={detail} onClose={() => setDetail(null)} />}
    </Page>
  );
}

/** One of the More about you details: pick an option to save it, or clear it. */
function DetailSheet({ me, detail, onClose }: { me: Me; detail: Detail; onClose: () => void }) {
  const { t, lang } = useI18n(), { save, busy } = useSaveMe();
  const current = me.details[detail.key];
  const done = async (v: string | null) => { if (await save('PATCH', '/me/profile', { details: { [detail.key]: v } })) onClose(); };
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{detail[lang]}</Txt>
      <Chips options={detail.options} value={current ? [current] : []} onChange={([id]) => { if (id && !busy) void done(id); }} />
      {current && <Button kind="plain" label={t('clear')} disabled={busy} onPress={() => void done(null)} />}
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

function AboutSheet({ me, field, onClose }: { me: Me; field: AboutField; onClose: () => void }) {
  const { t } = useI18n(), c = useTheme(), { save, busy } = useSaveMe();
  const about = ABOUT.find((a) => a.field === field)!;
  const [text, setText] = useState(field === 'heightCm' ? String(me.heightCm ?? '') : field === 'work' ? me.work ?? '' : '');
  const [langs, setLangs] = useState(me.languages);
  const [pending, setPending] = useState<string | null>(null);
  const needsConsent = SENSITIVE.includes(field) && !me.sensitiveConsent;
  const done = async (body: ProfileUpdate) => { if (await save('PATCH', '/me/profile', body)) onClose(); };
  const current = me[field] as string | null;

  let body;
  if (field === 'heightCm') {
    const n = Number(text), ok = n >= LIMITS.minHeightCm && n <= LIMITS.maxHeightCm;
    body = <>
      <NumberField label={t('cm', { n: '' }).trim()} value={text} onChange={setText} />
      <Button label={t('save')} busy={busy} disabled={!ok} onPress={() => void done({ heightCm: n })} />
      {me.heightCm && <Button kind="plain" label={t('clear')} disabled={busy} onPress={() => void done({ heightCm: null })} />}
    </>;
  } else if (field === 'work') {
    body = <>
      <Field label={t('work')} placeholder={t('workHint')} value={text} onChangeText={setText} maxLength={LIMITS.work} />
      <Button label={t('save')} busy={busy} onPress={() => void done({ work: text.trim() || null })} />
    </>;
  } else if (field === 'languages') {
    body = <>
      <Chips options={LANGUAGES} max={LANGUAGES.length} value={langs} onChange={setLangs} />
      <Button label={t('save')} busy={busy} disabled={!langs.length} onPress={() => void done({ languages: langs })} />
    </>;
  } else {
    const pick = (id: string) => (needsConsent ? setPending(id) : void done({ [field]: id }));
    body = <>
      <Chips options={about.list!} value={[pending ?? current].filter((x): x is string => !!x)} onChange={([id]) => pick(id)} />
      {needsConsent && pending && <>
        <View style={{ backgroundColor: c.raised, borderRadius: 16, padding: 16, gap: 6 }}>
          <Txt kind="strong">{t('sensitiveTitle')}</Txt><Txt kind="small">{t('sensitiveBody')}</Txt>
        </View>
        <Button label={t('sensitiveAgree')} busy={busy} onPress={() => void done({ [field]: pending, sensitiveConsent: true })} />
      </>}
      {current && field !== 'intention' && <Button kind="plain" label={t('clear')} disabled={busy} onPress={() => void done({ [field]: null })} />}
    </>;
  }
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t(about.key)}</Txt>
      {body}
      <Button kind="plain" label={t('cancel')} onPress={onClose} />
    </Sheet>
  );
}

// ---------------------------------------------------------------- Dating preferences

type Draft = Preferences;
type Open = 'interestedIn' | 'age' | 'distance' | 'height' | FilterKey;
const DISTANCES = [10, 25, 50, 100, 200, LIMITS.maxDistanceKm];
const FILTER_LABEL: Record<FilterKey, Key> = {
  intention: 'datingIntention', relationshipType: 'relationshipType', religion: 'religion', languages: 'languages', children: 'children',
  familyPlans: 'familyPlans', education: 'education', politics: 'politics', drinking: 'drinking', smoking: 'smoking',
};

export function Filters({ navigation }: ScreenProps<'Filters'>) {
  const { t, lang } = useI18n(), { data: me } = useMe(), { save, busy } = useSaveMe();
  const [draft, setDraft] = useState<Draft | null>(null), [open, setOpen] = useState<Open | null>(null);
  if (!me) return <Loading />;
  const age = me.age ?? 25;
  const d: Draft = draft ?? me.preferences ?? {
    interestedIn: [], minAge: Math.max(LIMITS.minAge, age - 5), maxAge: Math.min(LIMITS.maxAge, age + 5), maxDistanceKm: 100, filters: {},
  };
  const set = (patch: Partial<Draft>) => setDraft({ ...d, ...patch });
  const setFilter = <K extends keyof FiltersT>(k: K, v: FiltersT[K] | undefined) => {
    const filters = { ...d.filters };
    if (v) filters[k] = v; else delete filters[k];
    set({ filters });
  };
  const km = (n: number) => (n >= LIMITS.maxDistanceKm ? t('allKerala') : t('km', { n }));
  const names = (list: List, ids: readonly string[]) => ids.map((x) => label(list, x, lang)).join(', ');
  const submit = async () => { if (await save('PUT', '/me/preferences', d)) navigation.goBack(); };
  const h = d.filters.height;
  return (
    <Page top={false} footer={<Button label={t('showPeople')} busy={busy} disabled={!d.interestedIn.length} onPress={() => void submit()} />}>
      <Section title={t('filters')}>
        <ListRow first text={t('interestedIn')} value={names(GENDERS, d.interestedIn) || t('addValue')} onPress={() => setOpen('interestedIn')} />
        <ListRow text={t('myDistrict')} value={me.districtId ? label(DISTRICTS, me.districtId, lang) : ''} onPress={() => navigation.navigate('Edit', { section: 'basics' })} />
        <ListRow text={t('age')} note={t('alwaysDealbreaker')} value={`${d.minAge} - ${d.maxAge}`} onPress={() => setOpen('age')} />
        <ListRow text={t('distance')} note={t('alwaysDealbreaker')} value={km(d.maxDistanceKm)} onPress={() => setOpen('distance')} />
        <ListRow text={t('height')} note={h?.dealbreaker ? t('dealbreaker') : undefined} value={h ? t('heightRange', { a: h.min, b: h.max }) : t('openToAll')} onPress={() => setOpen('height')} />
        {FILTER_KEYS.map((k) => {
          const f = d.filters[k];
          return <ListRow key={k} text={t(FILTER_LABEL[k])} note={f?.dealbreaker ? t('dealbreaker') : undefined} value={f ? names(FILTERS[k], f.values) : t('openToAll')} onPress={() => setOpen(k)} />;
        })}
      </Section>
      <Txt kind="small" color={useTheme().soft}>{t('dealbreakerNote')}</Txt>
      {open && <FilterSheet key={open} open={open} draft={d} set={set} setFilter={setFilter} onClose={() => setOpen(null)} km={km} />}
    </Page>
  );
}

function FilterSheet({ open, draft: d, set, setFilter, onClose, km }: {
  open: Open; draft: Draft; set: (p: Partial<Draft>) => void; onClose: () => void; km: (n: number) => string;
  setFilter: <K extends keyof FiltersT>(k: K, v: FiltersT[K] | undefined) => void;
}) {
  const { t } = useI18n(), c = useTheme(), { data: me } = useMe(), nav = useNavigation<NativeStackNavigationProp<Routes>>();
  // Some dealbreakers come with Plus and Max; on Free they stay preferences.
  const paidOnly = (PAID_FILTERS as readonly string[]).includes(open) && !!me && !PLANS[me.plan].paidFilters;
  const upsell = <ListRow first text={t('dealbreaker')} note={t('withPlus')} icon="lock-closed-outline" onPress={() => { onClose(); nav.navigate('Plans', { plan: 'STANDARD' }); }} />;
  const [lo, setLo] = useState(String(open === 'height' ? d.filters.height?.min ?? 150 : d.minAge));
  const [hi, setHi] = useState(String(open === 'height' ? d.filters.height?.max ?? 185 : d.maxAge));
  let title: string, body;
  if (open === 'interestedIn') {
    title = t('interestedIn');
    body = <Chips options={GENDERS} max={GENDERS.length} value={d.interestedIn} onChange={(interestedIn) => set({ interestedIn })} />;
  } else if (open === 'distance') {
    title = t('distance');
    const options = [...new Set([...DISTANCES, d.maxDistanceKm])].sort((a, b) => a - b).map((n) => ({ id: String(n), en: km(n), ml: km(n) }));
    body = <Chips options={options} value={[String(d.maxDistanceKm)]} onChange={([v]) => set({ maxDistanceKm: Number(v) })} />;
  } else if (open === 'age' || open === 'height') {
    const [min, max] = open === 'age' ? [LIMITS.minAge, LIMITS.maxAge] : [LIMITS.minHeightCm, LIMITS.maxHeightCm];
    const a = Number(lo), b = Number(hi), ok = a >= min && b <= max && a <= b;
    title = open === 'age' ? t('ageRange') : t('height');
    const h = d.filters.height;
    body = <>
      <View style={row}><NumberField label={t('from')} value={lo} onChange={setLo} /><NumberField label={t('to')} value={hi} onChange={setHi} /></View>
      {open === 'height' && paidOnly && <View style={{ marginHorizontal: -18 }}>{upsell}</View>}
      {open === 'height' && !paidOnly && <View style={{ marginHorizontal: -18 }}><SwitchRow first text={t('dealbreaker')} value={!!h?.dealbreaker} disabled={!ok} onChange={(dealbreaker) => setFilter('height', { min: a, max: b, dealbreaker })} /></View>}
      <Button label={t('done')} disabled={!ok} onPress={() => { if (open === 'age') set({ minAge: a, maxAge: b }); else setFilter('height', { min: a, max: b, dealbreaker: !!h?.dealbreaker }); onClose(); }} />
      {open === 'height' && h && <Button kind="plain" label={t('openToAll')} onPress={() => { setFilter('height', undefined); onClose(); }} />}
    </>;
  } else {
    const k = open, f = d.filters[k];
    title = t(FILTER_LABEL[k]);
    const list = FILTERS[k] as List;
    body = <>
      <Chips options={list} max={list.length} value={(f?.values ?? []) as string[]}
        onChange={(values) => setFilter(k, values.length ? { values, dealbreaker: !!f?.dealbreaker } as never : undefined)} />
      <View style={{ marginHorizontal: -18 }}>{paidOnly ? upsell : <SwitchRow first text={t('dealbreaker')} value={!!f?.dealbreaker} disabled={!f} onChange={(dealbreaker) => f && setFilter(k, { ...f, dealbreaker } as never)} />}</View>
      {f && <Button kind="plain" label={t('openToAll')} onPress={() => setFilter(k, undefined)} />}
    </>;
  }
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{title}</Txt>
      {body}
      {open !== 'age' && open !== 'height' && <Button label={t('done')} onPress={onClose} />}
      <Txt kind="small" color={c.soft}>{open === 'age' || open === 'distance' ? t('alwaysDealbreaker') : t('dealbreakerNote')}</Txt>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Settings

const STATUS = { NONE: 'statusNone', PENDING: 'statusPending', APPROVED: 'statusApproved', REJECTED: 'statusRejected' } as const;

async function downloadData(json: string) {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'my-data.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    await Share.share({ message: json, title: 'my-data.json' });
  }
}

export function Settings({ navigation, onSignOut }: ScreenProps<'Settings'> & { onSignOut: () => Promise<void> }) {
  const { t, lang, setLang } = useI18n(), c = useTheme(), { data: me } = useMe(), { save, busy } = useSaveMe(), action = useAction();
  const [sheet, setSheet] = useState<'words' | 'delete' | null>(null);
  if (!me) return <Loading />;
  const s = me.settings;
  const setting = (k: keyof SettingsT) => (v: boolean) => void save('PATCH', '/me/settings', { [k]: v });
  const plan = me.plan[0] + me.plan.slice(1).toLowerCase();
  const phone = me.phone.replace(/^\+91(\d{5})(\d{5})$/, '$1 $2');
  return (
    <Page top={false}>
      <Section title={t('whoSees')}>
        <SwitchRow first text={t('showMe')} note={t('showMeNote')} value={me.discoverable} disabled={busy} onChange={(discoverable) => void save('PATCH', '/me/profile', { discoverable })} />
        <SwitchRow text={t('lastActive')} note={t('lastActiveNote')} value={s.showLastActive} disabled={busy} onChange={setting('showLastActive')} />
        <SwitchRow text={t('readReceipts')} note={t('readReceiptsNote')} value={s.readReceipts} disabled={busy} onChange={setting('readReceipts')} />
      </Section>
      <Section title={t('commentsLikes')}>
        <SwitchRow first text={t('commentFilter')} note={t('commentFilterNote')} value={s.commentFilter} disabled={busy} onChange={setting('commentFilter')} />
        <ListRow text={t('hiddenWords')} value={s.hiddenWords.length ? String(s.hiddenWords.length) : t('none')} onPress={() => setSheet('words')} />
      </Section>
      <Section title={t('notifications')}>
        <SwitchRow first text={t('notifyLikes')} value={s.notifyLikes} disabled={busy} onChange={setting('notifyLikes')} />
        <SwitchRow text={t('notifyMatches')} value={s.notifyMatches} disabled={busy} onChange={setting('notifyMatches')} />
        <SwitchRow text={t('notifyMessages')} value={s.notifyMessages} disabled={busy} onChange={setting('notifyMessages')} />
      </Section>
      <Section title={t('safety')}>
        <ListRow first icon="shield-outline" text={t('blocked')} onPress={() => navigation.navigate('Blocked')} />
        <ListRow icon="camera-outline" text={t('verifyTitle')} value={t(STATUS[me.verification.status])} onPress={() => navigation.navigate('Verify')} />
        {me.sensitiveConsent && <ListRow icon="trash-outline" text={t('sensitiveRemove')} note={t('sensitiveRemoveNote')} onPress={() => void save('DELETE', '/me/sensitive')} />}
      </Section>
      <Section title={t('account')}>
        <ListRow first icon="language-outline" text={t('language')} value={lang === 'en' ? 'English' : 'മലയാളം'} onPress={() => setLang(lang === 'en' ? 'ml' : 'en')} />
        <ListRow icon="star-outline" text={t('plan')} value={plan} />
        <ListRow icon="call-outline" text={t('phoneNumber')} value={phone} />
        <ListRow icon="download-outline" text={t('downloadData')} onPress={() => void action.run(async () => downloadData(JSON.stringify(await api('GET', '/me/export'), null, 2)))} />
      </Section>
      <View style={{ gap: 8 }}>
        <Button kind="quiet" label={t('signOut')} onPress={() => void onSignOut()} />
        <Button kind="plain" label={t('deleteAccount')} onPress={() => setSheet('delete')} />
      </View>
      {sheet === 'words' && <HiddenWords words={s.hiddenWords} onClose={() => setSheet(null)} />}
      <Sheet open={sheet === 'delete'} onClose={() => setSheet(null)}>
        <Txt kind="title">{t('deleteAccount')}</Txt><Txt color={c.soft}>{t('deleteBody')}</Txt>
        <Button kind="danger" busy={action.busy} label={t('deleteAccount')} onPress={() => void action.run(async () => { await api('DELETE', '/account'); await onSignOut(); })} />
        <Button kind="plain" label={t('cancel')} onPress={() => setSheet(null)} />
      </Sheet>
    </Page>
  );
}

function HiddenWords({ words, onClose }: { words: string[]; onClose: () => void }) {
  const { t } = useI18n(), c = useTheme(), { save, busy } = useSaveMe();
  const [word, setWord] = useState('');
  const clean = word.trim().toLowerCase(), full = words.length >= LIMITS.hiddenWords;
  const put = (hiddenWords: string[]) => save('PATCH', '/me/settings', { hiddenWords });
  return (
    <Sheet open onClose={onClose}>
      <Txt kind="title">{t('hiddenWords')}</Txt>
      <Txt kind="small" color={c.soft}>{t('hiddenWordsNote')}</Txt>
      {!!words.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {words.map((w) => (
            <Pressable key={w} accessibilityRole="button" accessibilityLabel={t('remove', { x: w })} disabled={busy} onPress={() => void put(words.filter((x) => x !== w))}
              style={[row, { gap: 6, minHeight: 44, borderRadius: 22, backgroundColor: c.raised, paddingLeft: 16, paddingRight: 12 }]}>
              <Txt kind="strong" style={{ fontSize: 16 }}>{w}</Txt><Ionicons name="close" size={18} color={c.text} />
            </Pressable>
          ))}
        </View>
      )}
      {!full && (
        <View style={[row, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 1 }}><Field label={t('hiddenWordAdd')} value={word} onChangeText={setWord} maxLength={LIMITS.hiddenWord} autoCapitalize="none" style={{ minWidth: 0, width: '100%' }} /></View>
          <Button kind="sky" label={t('add')} busy={busy} disabled={clean.length < 2 || words.includes(clean)} onPress={() => void put([...words, clean]).then((ok) => ok && setWord(''))} />
        </View>
      )}
      <Button kind="plain" label={t('done')} onPress={onClose} />
    </Sheet>
  );
}
