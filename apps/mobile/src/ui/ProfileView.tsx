import { ReactNode } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CHILDREN, DETAILS, DISTRICTS, EDUCATION, FAMILY_PLANS, HABITS, INTENTIONS, INTERESTS, LANGUAGES, LikeInput, POLITICS, PROMPTS, PublicProfile, RELATIONSHIP_TYPES, RELIGIONS,
} from '@app/shared';
import { mediaUrl } from '../lib/api';
import { label, useI18n } from '../lib/i18n';
import { font, useTheme } from '../lib/theme';
import { Card, IconName, LikeButton, row, Txt } from './kit';

export type Target = Pick<LikeInput, 'targetType' | 'targetId'>;

/** A profile as a scrolling column. Every photo and answer can be liked on its own. */
export function ProfileView({ profile: p, onLike, actions }: { profile: PublicProfile; onLike?: (t: Target) => void; actions?: ReactNode }) {
  const { t, lang } = useI18n(), c = useTheme();
  const photo = (i: number) => p.photos[i] && (
    <View key={p.photos[i].id} style={{ width: '100%', aspectRatio: 4 / 5, borderRadius: 20, overflow: 'hidden', backgroundColor: c.raised }}>
      <Image source={{ uri: mediaUrl(p.photos[i].url), cacheKey: p.photos[i].id }} accessibilityLabel={p.name} style={{ flex: 1 }} contentFit="cover" transition={150} />
      {onLike && <View style={{ position: 'absolute', right: 14, bottom: 14 }}><LikeButton onPhoto label={t('likePhoto', { name: p.name })} onPress={() => onLike({ targetType: 'PHOTO', targetId: p.photos[i].id })} /></View>}
    </View>
  );
  const prompt = (i: number) => p.prompts[i] && (
    <Card key={p.prompts[i].id} style={{ padding: 20, paddingBottom: onLike ? 14 : 20, gap: 10 }}>
      <Txt kind="small" color={c.soft} style={{ fontFamily: font.medium }}>{label(PROMPTS, p.prompts[i].promptId, lang)}</Txt>
      <Txt kind="answer" accessibilityRole="text">{p.prompts[i].answer}</Txt>
      {onLike && <View style={{ alignSelf: 'flex-end' }}><LikeButton label={t('likePrompt', { name: p.name })} onPress={() => onLike({ targetType: 'PROMPT', targetId: p.prompts[i].id })} /></View>}
    </Card>
  );
  const fact = (icon: IconName, text: string, first?: boolean) => (
    <View style={[row, { minHeight: 50, borderTopWidth: first ? 0 : 1, borderColor: c.line }]}><Ionicons name={icon} size={20} color={c.text} /><Txt kind="strong" style={{ flex: 1 }}>{text}</Txt></View>
  );
  const opt = (list: readonly { id: string; en: string; ml: string }[], id: string | null) => (id ? label(list, id, lang) : null);
  const habit = (name: string, id: string | null) => id && `${name}: ${label(HABITS, id, lang)}`;
  // Short answers sit side by side on one line; longer ones get a row each.
  const vitals = ([] as [IconName, string | null][]).concat([
    ['resize-outline', p.heightCm ? t('cm', { n: p.heightCm }) : null],
    ['wine-outline', habit(t('drinking'), p.drinking)],
    ['flame-outline', habit(t('smoking'), p.smoking)],
    ['happy-outline', opt(CHILDREN, p.children)],
  ]).filter((v): v is [IconName, string] => !!v[1]);
  const rows = ([] as [IconName, string | null][]).concat([
    ['location-outline', label(DISTRICTS, p.districtId, lang)],
    ['briefcase-outline', p.work],
    ['school-outline', opt(EDUCATION, p.education)],
    ['search-outline', label(INTENTIONS, p.intention, lang)],
    ['heart-circle-outline', opt(RELATIONSHIP_TYPES, p.relationshipType)],
    ['people-outline', opt(FAMILY_PLANS, p.familyPlans)],
    ['book-outline', opt(RELIGIONS, p.religion)],
    ['megaphone-outline', opt(POLITICS, p.politics)],
    ['language-outline', p.languages.map((l) => label(LANGUAGES, l, lang)).join(', ') || null],
  ]).filter((v): v is [IconName, string] => !!v[1]);
  const details = DETAILS.flatMap((d) => { const v = p.details[d.key]; return v ? [{ key: d.key, icon: d.icon as IconName, name: d[lang], text: label(d.options, v, lang) }] : []; });
  return (
    <View style={{ gap: 14 }}>
      <View style={row}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={[row, { gap: 8 }]}>
            <Txt kind="display" style={{ flexShrink: 1 }}>{p.name}, {p.age}</Txt>
            {p.verified && <View accessible accessibilityRole="image" accessibilityLabel={t('verified')} style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.sky, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={16} color={c.onSky} /></View>}
          </View>
        </View>
        {actions}
      </View>
      {photo(0)}{prompt(0)}
      <Card style={{ paddingHorizontal: 18 }}>
        {vitals.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4, paddingVertical: 12 }}>
            {vitals.map(([icon, text]) => <View key={icon} style={[row, { gap: 6, minHeight: 30 }]}><Ionicons name={icon} size={19} color={c.text} /><Txt kind="strong">{text}</Txt></View>)}
          </View>
        )}
        {rows.map(([icon, text], k) => <View key={icon}>{fact(icon, text, k === 0 && !vitals.length)}</View>)}
      </Card>
      {!!p.bio && <Txt style={{ fontSize: 18, lineHeight: 26, paddingHorizontal: 4 }}>{p.bio}</Txt>}
      {!!p.interests.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {p.interests.map((x) => <View key={x} style={{ borderRadius: 22, backgroundColor: c.raised, paddingHorizontal: 16, paddingVertical: 8 }}><Txt kind="strong" style={{ fontSize: 16 }}>{label(INTERESTS, x, lang)}</Txt></View>)}
        </View>
      )}
      {details.length > 0 && (
        <Card style={{ padding: 18, gap: 12 }}>
          <Txt kind="strong">{t('moreAbout', { name: p.name })}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {details.map((d) => (
              <View key={d.key} accessible accessibilityLabel={`${d.name}: ${d.text}`} style={[row, { gap: 6, borderRadius: 20, borderWidth: 1, borderColor: c.edge, paddingHorizontal: 12, paddingVertical: 7 }]}>
                <Ionicons name={d.icon} size={16} color={c.accent} /><Txt kind="small" style={{ fontFamily: font.medium }} color={c.text}>{d.text}</Txt>
              </View>
            ))}
          </View>
        </Card>
      )}
      {photo(1)}{prompt(1)}{photo(2)}{prompt(2)}{photo(3)}{photo(4)}{photo(5)}
    </View>
  );
}
