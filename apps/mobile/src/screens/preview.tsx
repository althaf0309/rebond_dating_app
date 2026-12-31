import { useCallback } from 'react';
import { ScrollView, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import type { ProfilePreview } from '@app/shared';
import { api } from '../lib/api';
import { Key, useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { useTheme } from '../lib/theme';
import { Button, LoadError, Loading, row, Txt } from '../ui/kit';
import { ProfileView } from '../ui/ProfileView';

const HIDDEN: Record<ProfilePreview['hidden'][number], Key> = {
  INCOMPLETE: 'previewIncomplete', NO_APPROVED_PHOTO: 'previewNoPhoto', NOT_DISCOVERABLE: 'previewNotDiscoverable',
};

/** Your profile exactly as other people see it: from the server, so it matches Discover. */
export function PreviewProfile({ navigation }: ScreenProps<'PreviewProfile'>) {
  const { t } = useI18n(), c = useTheme();
  const q = useQuery({ queryKey: ['preview'], queryFn: () => api<ProfilePreview>('GET', '/me/preview') });
  // Back from editing: show the change.
  const { refetch } = q;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  if (q.isPending) return <Loading />;
  if (!q.data) return <LoadError onRetry={() => void q.refetch()} />;
  const { profile, hiddenPhotos, hidden } = q.data;
  const notes = [
    ...hidden.map((h) => t(HIDDEN[h])),
    ...(hiddenPhotos ? [t('previewHiddenPhotos', { n: hiddenPhotos })] : []),
  ];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <View accessibilityLiveRegion="polite" style={{ backgroundColor: c.raised, borderRadius: 20, padding: 16, gap: 10 }}>
          <View style={[row, { gap: 10 }]}>
            <Ionicons name="eye-outline" size={22} color={c.accent} />
            <Txt kind="strong" style={{ flex: 1 }}>{t('previewNote')}</Txt>
          </View>
          {notes.map((n) => (
            <View key={n} style={[row, { gap: 10, alignItems: 'flex-start' }]}>
              <Ionicons name="information-circle-outline" size={20} color={c.text} style={{ marginTop: 1 }} />
              <Txt kind="small" style={{ flex: 1 }}>{n}</Txt>
            </View>
          ))}
        </View>
        <ProfileView profile={profile} />
        <Button kind="sky" icon="pencil" label={t('editProfileTitle')} onPress={() => navigation.navigate('EditProfile')} />
      </ScrollView>
    </View>
  );
}
