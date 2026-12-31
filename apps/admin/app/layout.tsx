import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import './globals.css';
import { Shell } from './shell';

// The app's typefaces: Plus Jakarta Sans for text, Fraunces for page titles, Anek Malayalam for Malayalam names.
const jakarta = localFont({
  variable: '--font-text', display: 'swap',
  src: [
    { path: '../../../node_modules/@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf', weight: '400' },
    { path: '../../../node_modules/@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf', weight: '500' },
    { path: '../../../node_modules/@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf', weight: '600' },
    { path: '../../../node_modules/@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf', weight: '700' },
  ],
});
const fraunces = localFont({
  variable: '--font-display', display: 'swap',
  src: [{ path: '../../../node_modules/@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf', weight: '600' }],
});
const malayalam = localFont({
  variable: '--font-ml', display: 'swap',
  src: [
    { path: '../../../node_modules/@expo-google-fonts/anek-malayalam/400Regular/AnekMalayalam_400Regular.ttf', weight: '400' },
    { path: '../../../node_modules/@expo-google-fonts/anek-malayalam/600SemiBold/AnekMalayalam_600SemiBold.ttf', weight: '600' },
    { path: '../../../node_modules/@expo-google-fonts/anek-malayalam/700Bold/AnekMalayalam_700Bold.ttf', weight: '700' },
  ],
});

export const metadata: Metadata = { title: 'Dating App admin', robots: { index: false } };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${jakarta.variable} ${fraunces.variable} ${malayalam.variable}`}><body><Shell>{children}</Shell></body></html>;
}
