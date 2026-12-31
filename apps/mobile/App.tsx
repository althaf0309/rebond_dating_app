import { useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Fraunces_500Medium } from '@expo-google-fonts/fraunces/500Medium';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { AnekMalayalam_400Regular } from '@expo-google-fonts/anek-malayalam/400Regular';
import { AnekMalayalam_600SemiBold } from '@expo-google-fonts/anek-malayalam/600SemiBold';
import { AnekMalayalam_700Bold } from '@expo-google-fonts/anek-malayalam/700Bold';
import { NotoSerifMalayalam_600SemiBold } from '@expo-google-fonts/noto-serif-malayalam/600SemiBold';
import { NotoSerifMalayalam_700Bold } from '@expo-google-fonts/noto-serif-malayalam/700Bold';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Tokens } from '@app/shared';
import { api, session } from './src/lib/api';
import { queryClient, RealtimeProvider, useIncoming, useMe, useRooms, useTalk } from './src/lib/data';
import { I18nProvider, useI18n } from './src/lib/i18n';
import { navRef, type Routes, type TabRoutes } from './src/lib/nav';
import { font, fontFor, useTheme } from './src/lib/theme';
import { Chat } from './src/screens/Chat';
import { Discover } from './src/screens/Discover';
import { Profile } from './src/screens/Profile';
import { Rooms } from './src/screens/Rooms';
import { SignIn } from './src/screens/SignIn';
import { EditProfile, Filters, Settings } from './src/screens/settings';
import { Blocked, Edit, Like, Onboarding, Verify } from './src/screens/simple';
import { LikesTab } from './src/screens/tabs';
import { Standouts } from './src/screens/standouts';
import { Plans } from './src/screens/plans';
import { Talk } from './src/screens/Talk';
import { Kyc } from './src/screens/Kyc';
import { BouquetProvider } from './src/ui/Bouquet';
import { CallProvider } from './src/ui/Calls';
import { SeenProfile, YourLikes } from './src/screens/yours';
import { PreviewProfile } from './src/screens/preview';
import { IconName, LoadError, Loading, ToastProvider } from './src/ui/kit';

const Stack = createNativeStackNavigator<Routes>();
const Tab = createBottomTabNavigator<TabRoutes>();
const ICONS = { Discover: 'compass-outline', Standouts: 'star-outline', Likes: 'heart-outline', Rooms: 'chatbubbles-outline', Talk: 'call-outline', Profile: 'person-outline' } as const;

function Tabs() {
  const { t, lang } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), { data: rooms } = useRooms(), { data: incoming } = useIncoming();
  const unread = rooms?.reduce((n, r) => n + r.unread, 0) || undefined;
  const talkUnread = useTalk().data?.chats.reduce((n, r) => n + r.unread, 0) || undefined;
  return (
    <Tab.Navigator screenOptions={({ route }) => ({
      headerShown: false, tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line, height: 64 + i.bottom },
      tabBarLabelStyle: { fontFamily: fontFor(font.medium, lang), fontSize: 10.5, lineHeight: 15, letterSpacing: -0.2 },
      tabBarBadgeStyle: { backgroundColor: c.sky, color: c.onSky, fontFamily: fontFor(font.bold, lang), borderWidth: 2, borderColor: c.bg },
      tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? ICONS[route.name].replace('-outline', '') as IconName : ICONS[route.name]} color={color} size={25} />,
    })}>
      <Tab.Screen name="Discover" component={Discover} options={{ title: t('discover') }} />
      <Tab.Screen name="Standouts" component={Standouts} options={{ title: t('standouts') }} />
      <Tab.Screen name="Likes" component={LikesTab} options={{ title: t('likes'), tabBarBadge: incoming?.count || undefined }} />
      <Tab.Screen name="Rooms" component={Rooms} options={{ title: t('rooms'), tabBarBadge: unread }} />
      <Tab.Screen name="Talk" component={Talk} options={{ title: t('calls'), tabBarBadge: talkUnread }} />
      <Tab.Screen name="Profile" component={Profile} options={{ title: t('profile') }} />
    </Tab.Navigator>
  );
}

function SignedIn({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { t, lang } = useI18n(), c = useTheme(), me = useMe();
  const [onboarding, setOnboarding] = useState(false);
  // Stay until the last step, even if the profile becomes complete part-way through. People also
  // come back here if every photo is rejected, because the profile is then incomplete again.
  if (me.data?.missing.length && !onboarding) setOnboarding(true);
  if (me.isPending) return <Loading />;
  if (!me.data) return <LoadError onRetry={() => void me.refetch()} />;
  if (onboarding) return <Onboarding onDone={() => setOnboarding(false)} />;
  return (
    <RealtimeProvider>
      <NavigationContainer ref={navRef} theme={{ ...DefaultTheme, dark: c.isDark, colors: { primary: c.text, background: c.bg, card: c.bg, text: c.text, border: c.line, notification: c.sky } }}>
        <CallProvider><BouquetProvider>
        <Stack.Navigator screenOptions={{ headerTitleStyle: { fontFamily: fontFor(font.display, lang), fontSize: 21 }, headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="Chat" component={Chat} options={{ title: '' }} />
          <Stack.Screen name="Like" component={Like} options={{ title: '' }} />
          <Stack.Screen name="EditProfile" component={EditProfile} options={{ title: t('editProfileTitle') }} />
          <Stack.Screen name="PreviewProfile" component={PreviewProfile} options={{ title: t('previewTitle') }} />
          <Stack.Screen name="Filters" component={Filters} options={{ title: t('filters') }} />
          <Stack.Screen name="Settings" options={{ title: t('settings') }}>{(props) => <Settings {...props} onSignOut={onSignOut} />}</Stack.Screen>
          <Stack.Screen name="Edit" component={Edit} options={{ title: '' }} />
          <Stack.Screen name="Verify" component={Verify} options={{ title: '' }} />
          <Stack.Screen name="Kyc" component={Kyc} options={{ title: '' }} />
          <Stack.Screen name="Blocked" component={Blocked} options={{ title: t('blocked') }} />
          <Stack.Screen name="Plans" component={Plans} options={{ title: t('plans') }} />
          <Stack.Screen name="YourLikes" component={YourLikes} options={{ title: t('yourLikes') }} />
          <Stack.Screen name="SeenProfile" component={SeenProfile} options={{ title: '' }} />
        </Stack.Navigator>
        </BouquetProvider></CallProvider>
      </NavigationContainer>
    </RealtimeProvider>
  );
}

function Root() {
  const [state, setState] = useState<'loading' | 'out' | 'in'>('loading');
  const leave = () => { queryClient.clear(); setState('out'); };
  useEffect(() => {
    session.onSignedOut(leave);
    void session.restore().then((ok) => setState(ok ? 'in' : 'out'));
  }, []);
  const signIn = async (t: Tokens) => { await session.start(t); queryClient.clear(); setState('in'); };
  const signOut = async () => {
    await api('POST', '/auth/logout').catch(() => {}); // sign out locally even when offline
    await session.end();
    leave();
  };
  if (state === 'loading') return <Loading />;
  return state === 'in' ? <SignedIn onSignOut={signOut} /> : <SignIn onSignedIn={signIn} />;
}

export default function App() {
  const [ready, error] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, Fraunces_500Medium, Fraunces_600SemiBold,
    AnekMalayalam_400Regular, AnekMalayalam_600SemiBold, AnekMalayalam_700Bold, NotoSerifMalayalam_600SemiBold, NotoSerifMalayalam_700Bold, ...Ionicons.font,
  });
  if (!ready && !error) return null;
  return (
    <SafeAreaProvider><QueryClientProvider client={queryClient}><I18nProvider><ToastProvider>
      <StatusBar style="dark" /><Root />
    </ToastProvider></I18nProvider></QueryClientProvider></SafeAreaProvider>
  );
}
