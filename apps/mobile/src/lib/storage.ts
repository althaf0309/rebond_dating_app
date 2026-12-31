import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/** Keychain/Keystore on phones. The web build is a development preview only, so localStorage is acceptable there. */
export const storage = Platform.OS === 'web'
  ? {
      get: async (k: string) => localStorage.getItem(k),
      set: async (k: string, v: string) => localStorage.setItem(k, v),
      remove: async (k: string) => localStorage.removeItem(k),
    }
  : { get: SecureStore.getItemAsync, set: SecureStore.setItemAsync, remove: SecureStore.deleteItemAsync };
