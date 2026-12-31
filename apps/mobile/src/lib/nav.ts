import type { PaidPlan } from '@app/shared';
import { createNavigationContainerRef, type NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type EditSection = 'basics' | 'preferences' | 'photos' | 'prompts';
export type TabRoutes = { Discover: undefined; Standouts: undefined; Likes: undefined; Rooms: undefined; Talk: undefined; Profile: undefined };
export type Routes = {
  Tabs: NavigatorScreenParams<TabRoutes> | undefined;
  Chat: { roomId: string };
  /** One person who liked you, opened from the Likes tab. */
  Like: { userId: string };
  Edit: { section: EditSection };
  EditProfile: undefined;
  PreviewProfile: undefined;
  Filters: undefined;
  Settings: undefined;
  Blocked: undefined;
  Verify: undefined;
  /** PAN check, needed to take paid calls and to withdraw. */
  Kyc: undefined;
  Plans: { plan?: PaidPlan } | undefined;
  /** Profile area: people you liked or passed, and one of them opened. */
  YourLikes: { tab: 'liked' | 'passed' };
  SeenProfile: { userId: string; tab: 'liked' | 'passed' };
};
/** For navigating from outside a screen (the bouquet animation, which plays over any screen). */
export const navRef = createNavigationContainerRef<Routes>();
export type ScreenProps<R extends keyof Routes> = NativeStackScreenProps<Routes, R>;
