/**
 * White and sky blue, always light. Sky blue fills buttons, choices and likes; text on it stays
 * near-black (12:1). Deep sky blue marks the active tab, links and switches that are on (6.5:1 on white).
 */
export const sky = '#9AD3F0';

const theme = {
  bg: '#FFFFFF', card: '#FFFFFF', raised: '#EEF7FC', line: '#D6E9F4', edge: '#7B8A96', text: '#0B0D10', soft: '#55626D',
  primary: sky, onPrimary: '#0B0D10', sky, onSky: '#0B0D10', accent: '#00608F', danger: '#B3261E', isDark: false,
};
export type Theme = typeof theme;
export const useTheme = (): Theme => theme;

/**
 * Plus Jakarta Sans for reading and controls; Fraunces, a soft serif, for the few things that should
 * feel personal: names, page titles and prompt answers. Neither has Malayalam letters, so in
 * Malayalam each is swapped for a partner (see fontFor): Anek Malayalam for text, narrow enough for
 * tab labels and list rows, and Noto Serif Malayalam for the serif parts.
 */
export const font = {
  body: 'PlusJakartaSans_400Regular', medium: 'PlusJakartaSans_600SemiBold', bold: 'PlusJakartaSans_700Bold',
  display: 'Fraunces_600SemiBold',
  /** Prompt answers: the same serif, lighter, because they run to several lines. */
  answer: 'Fraunces_500Medium',
};
const ML_FONT: Record<string, string> = {
  [font.body]: 'AnekMalayalam_400Regular', [font.medium]: 'AnekMalayalam_600SemiBold', [font.bold]: 'AnekMalayalam_700Bold',
  [font.display]: 'NotoSerifMalayalam_700Bold', [font.answer]: 'NotoSerifMalayalam_600SemiBold',
};
/** The font to draw `family` in for this language. */
export const fontFor = (family: string, lang: 'en' | 'ml') => (lang === 'ml' ? ML_FONT[family] ?? family : family);
