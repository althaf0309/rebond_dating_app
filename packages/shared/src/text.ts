/**
 * Finds contact details in text that strangers can see (profiles and like comments).
 * Scams start by moving people off the app, where blocking and reporting stop working.
 * Private chat between matches is not filtered.
 */
const PATTERNS = [
  /(?:\+?91[\s.-]*)?[6-9](?:[\s.()-]*\d){9}/, // Indian mobile numbers, however they are spaced
  /https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(?:com|in|net|org|me|co|io|app|link|ly)\b/i,
  /[\w.+-]+@[\w-]+/, // email and UPI ids
  /(?:^|\s)@[\w.]{3,}/,
  /\b(?:insta(?:gram)?|whats?\s?app|telegram|snap(?:chat)?)\s*(?:id|me|no|number)?\s*[:=@-]\s*\S{3,}/i,
];
export const hasContactInfo = (text: string) => PATTERNS.some((p) => p.test(text));

/**
 * Abusive words for the "Comment filter" setting: English, and Malayalam in both scripts and
 * Manglish. Matched as whole words, case ignored. Needs review by native speakers before launch.
 */
const ABUSE = [
  'fuck', 'fucking', 'bitch', 'slut', 'whore', 'bastard', 'cunt', 'dick', 'pussy', 'randi', 'chutiya', 'madarchod', 'bhenchod',
  'myre', 'myran', 'poori', 'poorimone', 'thayoli', 'kunna', 'pundachi', 'koothichi', 'veshya', 'mairu',
  'മൈര്', 'മൈരൻ', 'പൂറി', 'തായോളി', 'കുണ്ണ', 'പുണ്ടച്ചി', 'വേശ്യ',
];
const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
export const hasAbuse = (text: string) => words(text).some((w) => ABUSE.includes(w));
/** True when the text contains one of the person's hidden words (a word or phrase, case ignored). */
export const hasHiddenWord = (text: string, hidden: string[]) => {
  const lower = text.toLowerCase(), list = words(text);
  return hidden.some((h) => (h.includes(' ') ? lower.includes(h) : list.includes(h)));
};
