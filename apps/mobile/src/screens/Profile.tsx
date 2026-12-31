import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { DISTRICTS, PLANS } from '@app/shared';
import { mediaUrl } from '../lib/api';
import { useMe } from '../lib/data';
import { label, useI18n } from '../lib/i18n';
import type { Routes } from '../lib/nav';
import { useTheme } from '../lib/theme';
import { Card, IconButton, ListRow, Loading, Page, row, Txt } from '../ui/kit';

const STATUS = { NONE: 'statusNone', PENDING: 'statusPending', APPROVED: 'statusApproved', REJECTED: 'statusRejected' } as const;

export function Profile() {
  const { t, lang } = useI18n(), c = useTheme(), nav = useNavigation<NativeStackNavigationProp<Routes>>();
  const { data: me } = useMe();
  if (!me) return <Loading />;
  return (
    <Page>
      <View style={{ alignItems: 'flex-end', marginBottom: -20 }}>
        <IconButton tone="outline" name="settings-outline" label={t('settings')} onPress={() => nav.navigate('Settings')} />
      </View>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('editProfileTitle')} onPress={() => nav.navigate('EditProfile')} style={{ marginBottom: 8 }}>
          <View style={{ padding: 5, borderRadius: 70, borderWidth: 4, borderColor: c.sky }}>
            <Image source={{ uri: mediaUrl(me.photos[0]?.url ?? ''), cacheKey: me.photos[0]?.id }} style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: c.raised }} />
          </View>
          <View style={{ position: 'absolute', right: 2, bottom: 2, width: 40, height: 40, borderRadius: 20, backgroundColor: c.sky, borderWidth: 3, borderColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="pencil" size={18} color={c.onSky} />
          </View>
        </Pressable>
        <Txt kind="display" style={{ textAlign: 'center' }}>{me.name}, {me.age}</Txt>
        {me.districtId && <View style={[row, { gap: 6 }]}><Ionicons name="location-outline" size={18} color={c.soft} /><Txt color={c.soft}>{label(DISTRICTS, me.districtId, lang)}</Txt></View>}
      </View>
      {!me.photos.some((p) => p.status === 'APPROVED') && <View style={{ backgroundColor: c.raised, borderRadius: 20, padding: 16 }}><Txt>{t('photosWaiting')}</Txt></View>}
      <Pressable accessibilityRole="button" onPress={() => nav.navigate('Plans')} style={({ pressed }) => [row, { backgroundColor: c.raised, borderRadius: 20, padding: 18, opacity: pressed ? 0.8 : 1 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt kind="title">{t('onPlan', { plan: PLANS[me.plan].name })}</Txt>
          <Txt kind="small" color={c.soft}>{me.planExpiresAt ? t('activeUntil', { date: new Date(me.planExpiresAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) }) : t('upgrade')}</Txt>
          {(me.boosts > 0 || me.bouquets > 0) && <Txt kind="small" color={c.soft}>{t('boosts')}: {me.boosts}. {t('bouquets')}: {me.bouquets}</Txt>}
        </View>
        <Ionicons name="chevron-forward" size={22} color={c.text} />
      </Pressable>
      <Card>
        <ListRow first icon="person-outline" text={t('editProfileTitle')} onPress={() => nav.navigate('EditProfile')} />
        <ListRow icon="eye-outline" text={t('previewRow')} onPress={() => nav.navigate('PreviewProfile')} />
        <ListRow icon="options-outline" text={t('filters')} onPress={() => nav.navigate('Filters')} />
        <ListRow icon="heart-outline" text={t('yourLikes')} onPress={() => nav.navigate('YourLikes', { tab: 'liked' })} />
        <ListRow icon="close-circle-outline" text={t('yourPasses')} onPress={() => nav.navigate('YourLikes', { tab: 'passed' })} />
        <ListRow icon="camera-outline" text={t('verifyTitle')} value={t(STATUS[me.verification.status])} onPress={() => nav.navigate('Verify')} />
        <ListRow icon="settings-outline" text={t('settings')} onPress={() => nav.navigate('Settings')} />
      </Card>
    </Page>
  );
}
