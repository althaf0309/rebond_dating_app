/** Fixed lists shared by the API (validation) and the app (pickers). Ids are stored in the DB: never rename one. */

/** Users pick a district; we only ever store its centre, never a GPS position. */
export const DISTRICTS = [
  { id: 'thiruvananthapuram', en: 'Thiruvananthapuram', ml: 'തിരുവനന്തപുരം', lat: 8.52, lng: 76.94 },
  { id: 'kollam', en: 'Kollam', ml: 'കൊല്ലം', lat: 8.89, lng: 76.61 },
  { id: 'pathanamthitta', en: 'Pathanamthitta', ml: 'പത്തനംതിട്ട', lat: 9.26, lng: 76.79 },
  { id: 'alappuzha', en: 'Alappuzha', ml: 'ആലപ്പുഴ', lat: 9.5, lng: 76.34 },
  { id: 'kottayam', en: 'Kottayam', ml: 'കോട്ടയം', lat: 9.59, lng: 76.52 },
  { id: 'idukki', en: 'Idukki', ml: 'ഇടുക്കി', lat: 9.85, lng: 76.97 },
  { id: 'ernakulam', en: 'Ernakulam', ml: 'എറണാകുളം', lat: 9.98, lng: 76.28 },
  { id: 'thrissur', en: 'Thrissur', ml: 'തൃശ്ശൂർ', lat: 10.53, lng: 76.21 },
  { id: 'palakkad', en: 'Palakkad', ml: 'പാലക്കാട്', lat: 10.78, lng: 76.65 },
  { id: 'malappuram', en: 'Malappuram', ml: 'മലപ്പുറം', lat: 11.05, lng: 76.07 },
  { id: 'kozhikode', en: 'Kozhikode', ml: 'കോഴിക്കോട്', lat: 11.26, lng: 75.78 },
  { id: 'wayanad', en: 'Wayanad', ml: 'വയനാട്', lat: 11.61, lng: 76.08 },
  { id: 'kannur', en: 'Kannur', ml: 'കണ്ണൂർ', lat: 11.87, lng: 75.37 },
  { id: 'kasaragod', en: 'Kasaragod', ml: 'കാസർഗോഡ്', lat: 12.5, lng: 74.99 },
] as const;

export const GENDERS = [
  { id: 'WOMAN', en: 'Woman', ml: 'സ്ത്രീ' },
  { id: 'MAN', en: 'Man', ml: 'പുരുഷൻ' },
  { id: 'NONBINARY', en: 'Non-binary', ml: 'നോൺ-ബൈനറി' },
] as const;

export const INTENTIONS = [
  { id: 'LONG_TERM', en: 'Long-term relationship', ml: 'ദീർഘകാല ബന്ധം' },
  { id: 'MARRIAGE', en: 'Marriage', ml: 'വിവാഹം' },
  { id: 'OPEN_TO_SEE', en: 'Open to seeing where it goes', ml: 'എവിടെ എത്തുമെന്ന് നോക്കാം' },
  { id: 'STILL_DECIDING', en: 'Still figuring it out', ml: 'തീരുമാനിച്ചിട്ടില്ല' },
] as const;

export const LANGUAGES = [
  { id: 'ml', en: 'Malayalam', ml: 'മലയാളം' },
  { id: 'en', en: 'English', ml: 'ഇംഗ്ലീഷ്' },
  { id: 'hi', en: 'Hindi', ml: 'ഹിന്ദി' },
  { id: 'ta', en: 'Tamil', ml: 'തമിഴ്' },
  { id: 'kn', en: 'Kannada', ml: 'കന്നഡ' },
  { id: 'ar', en: 'Arabic', ml: 'അറബിക്' },
] as const;

export const INTERESTS = [
  { id: 'movies', en: 'Movies', ml: 'സിനിമ' },
  { id: 'music', en: 'Music', ml: 'സംഗീതം' },
  { id: 'travel', en: 'Travel', ml: 'യാത്ര' },
  { id: 'food', en: 'Food', ml: 'ഭക്ഷണം' },
  { id: 'football', en: 'Football', ml: 'ഫുട്ബോൾ' },
  { id: 'cricket', en: 'Cricket', ml: 'ക്രിക്കറ്റ്' },
  { id: 'reading', en: 'Reading', ml: 'വായന' },
  { id: 'fitness', en: 'Fitness', ml: 'ഫിറ്റ്നസ്' },
  { id: 'gaming', en: 'Gaming', ml: 'ഗെയിമിംഗ്' },
  { id: 'photography', en: 'Photography', ml: 'ഫോട്ടോഗ്രഫി' },
  { id: 'cooking', en: 'Cooking', ml: 'പാചകം' },
  { id: 'art', en: 'Art', ml: 'കല' },
  { id: 'dance', en: 'Dance', ml: 'നൃത്തം' },
  { id: 'nature', en: 'Nature', ml: 'പ്രകൃതി' },
  { id: 'pets', en: 'Pets', ml: 'വളർത്തുമൃഗങ്ങൾ' },
  { id: 'bikes', en: 'Bikes & rides', ml: 'ബൈക്ക് യാത്ര' },
] as const;

export const PROMPTS = [
  { id: 'perfect_sunday', en: 'A perfect Sunday', ml: 'എന്റെ പെർഫെക്റ്റ് ഞായറാഴ്ച' },
  { id: 'chai_or_coffee', en: 'Chai or coffee, and why', ml: 'ചായയോ കാപ്പിയോ, എന്തുകൊണ്ട്' },
  { id: 'get_along', en: "We'll get along if", ml: 'നമ്മൾ ചേരും, എങ്കിൽ' },
  { id: 'movie_rewatch', en: 'A movie I can always rewatch', ml: 'എത്ര കണ്ടാലും മടുക്കാത്ത സിനിമ' },
  { id: 'green_flag', en: 'The green flag I look for', ml: 'ഞാൻ ശ്രദ്ധിക്കുന്ന നല്ല ഗുണം' },
  { id: 'trip_story', en: 'A trip I still talk about', ml: 'ഇന്നും ഓർക്കുന്ന ഒരു യാത്ര' },
  { id: 'learning_now', en: "Something I'm learning", ml: 'ഇപ്പോൾ പഠിക്കുന്ന ഒരു കാര്യം' },
  { id: 'first_date', en: 'My idea of a first date', ml: 'ആദ്യ ഡേറ്റ് എങ്ങനെയാവണം' },
] as const;

/** "About you" answers. All optional; shown on the profile only when answered. */
export const EDUCATION = [
  { id: 'SCHOOL', en: 'School', ml: 'സ്കൂൾ' },
  { id: 'DIPLOMA', en: 'Diploma or ITI', ml: 'ഡിപ്ലോമ / ഐടിഐ' },
  { id: 'BACHELORS', en: "Bachelor's degree", ml: 'ബിരുദം' },
  { id: 'MASTERS', en: "Master's degree", ml: 'ബിരുദാനന്തര ബിരുദം' },
  { id: 'DOCTORATE', en: 'Doctorate', ml: 'ഡോക്ടറേറ്റ്' },
] as const;
export const RELATIONSHIP_TYPES = [
  { id: 'MONOGAMY', en: 'Monogamy', ml: 'ഏകപങ്കാളി ബന്ധം' },
  { id: 'NON_MONOGAMY', en: 'Non-monogamy', ml: 'ഏകപങ്കാളിയല്ലാത്ത ബന്ധം' },
  { id: 'FIGURING_OUT', en: 'Figuring it out', ml: 'തീരുമാനിച്ചിട്ടില്ല' },
] as const;
export const CHILDREN = [
  { id: 'NONE', en: "Don't have children", ml: 'കുട്ടികളില്ല' },
  { id: 'HAVE', en: 'Have children', ml: 'കുട്ടികളുണ്ട്' },
] as const;
export const FAMILY_PLANS = [
  { id: 'WANT', en: 'Want children', ml: 'കുട്ടികൾ വേണം' },
  { id: 'DONT_WANT', en: "Don't want children", ml: 'കുട്ടികൾ വേണ്ട' },
  { id: 'OPEN', en: 'Open to children', ml: 'കുട്ടികളോട് തുറന്ന മനസ്സ്' },
  { id: 'NOT_SURE', en: 'Not sure yet', ml: 'ഉറപ്പില്ല' },
] as const;
export const HABITS = [
  { id: 'YES', en: 'Yes', ml: 'ഉണ്ട്' },
  { id: 'SOMETIMES', en: 'Sometimes', ml: 'ഇടയ്ക്ക്' },
  { id: 'NO', en: 'No', ml: 'ഇല്ല' },
] as const;
/** Sensitive personal data: optional, never required, and saved only with explicit consent. */
export const RELIGIONS = [
  { id: 'HINDU', en: 'Hindu', ml: 'ഹിന്ദു' },
  { id: 'MUSLIM', en: 'Muslim', ml: 'മുസ്ലിം' },
  { id: 'CHRISTIAN', en: 'Christian', ml: 'ക്രിസ്ത്യൻ' },
  { id: 'SIKH', en: 'Sikh', ml: 'സിഖ്' },
  { id: 'BUDDHIST', en: 'Buddhist', ml: 'ബുദ്ധമതം' },
  { id: 'JAIN', en: 'Jain', ml: 'ജൈനമതം' },
  { id: 'SPIRITUAL', en: 'Spiritual', ml: 'ആത്മീയം' },
  { id: 'NONE', en: 'Not religious', ml: 'മതമില്ല' },
  { id: 'OTHER', en: 'Other', ml: 'മറ്റുള്ളവ' },
] as const;
export const POLITICS = [
  { id: 'LIBERAL', en: 'Liberal', ml: 'ലിബറൽ' },
  { id: 'MODERATE', en: 'Moderate', ml: 'മിതവാദി' },
  { id: 'CONSERVATIVE', en: 'Conservative', ml: 'യാഥാസ്ഥിതികം' },
  { id: 'NOT_POLITICAL', en: 'Not political', ml: 'രാഷ്ട്രീയമില്ല' },
  { id: 'OTHER', en: 'Other', ml: 'മറ്റുള്ളവ' },
] as const;

/**
 * More about you: single-choice details, all optional, shown on the profile only when answered.
 * Saved together in `profiles.details` as { key: option id }. Shown only, never filtered on.
 * Adding one is one entry here; `icon` is an Ionicons name. Each option reads on its own (a chip on
 * the profile shows no heading), so "Works out sometimes", not "Sometimes".
 */
const o = (id: string, en: string, ml: string) => ({ id, en, ml });
export const DETAILS = [
  { key: 'maritalStatus', icon: 'ribbon-outline', en: 'Marital status', ml: 'വൈവാഹിക നില', options: [
    o('NEVER_MARRIED', 'Never married', 'വിവാഹം കഴിച്ചിട്ടില്ല'), o('DIVORCED', 'Divorced', 'വിവാഹമോചിതർ'), o('SEPARATED', 'Separated', 'വേർപിരിഞ്ഞു'), o('WIDOWED', 'Widowed', 'വിധവ / വിഭാര്യൻ'),
  ] },
  { key: 'hometown', icon: 'home-outline', en: 'Hometown', ml: 'സ്വദേശം', options: [
    ...DISTRICTS.map((d) => o(d.id, `From ${d.en}`, `${d.ml} സ്വദേശി`)), o('OUTSIDE_KERALA', 'From outside Kerala', 'കേരളത്തിന് പുറത്തുനിന്ന്'), o('OUTSIDE_INDIA', 'From outside India', 'ഇന്ത്യക്ക് പുറത്തുനിന്ന്'),
  ] },
  { key: 'livingWith', icon: 'bed-outline', en: 'Lives with', ml: 'താമസം', options: [
    o('FAMILY', 'Lives with family', 'കുടുംബത്തോടൊപ്പം താമസം'), o('ALONE', 'Lives alone', 'ഒറ്റയ്ക്ക് താമസം'), o('FRIENDS', 'Lives with flatmates', 'സുഹൃത്തുക്കളോടൊപ്പം താമസം'), o('HOSTEL', 'Lives in a hostel or PG', 'ഹോസ്റ്റൽ / പിജിയിൽ താമസം'),
  ] },
  { key: 'employment', icon: 'business-outline', en: 'Work type', ml: 'ജോലിയുടെ തരം', options: [
    o('SALARIED', 'Salaried', 'ശമ്പള ജോലി'), o('GOVERNMENT', 'Government job', 'സർക്കാർ ജോലി'), o('BUSINESS', 'Own business', 'സ്വന്തം ബിസിനസ്'), o('SELF_EMPLOYED', 'Self-employed', 'സ്വയം തൊഴിൽ'),
    o('STUDENT', 'Student', 'വിദ്യാർത്ഥി'), o('ABROAD', 'Working abroad', 'വിദേശത്ത് ജോലി'), o('BETWEEN_JOBS', 'Between jobs', 'ജോലി മാറുന്നു'),
  ] },
  { key: 'diet', icon: 'restaurant-outline', en: 'Food', ml: 'ഭക്ഷണം', options: [
    o('NON_VEG', 'Non-vegetarian', 'നോൺ-വെജ്'), o('VEG', 'Vegetarian', 'വെജിറ്റേറിയൻ'), o('EGG', 'Eggetarian', 'മുട്ട കഴിക്കും'), o('VEGAN', 'Vegan', 'വീഗൻ'), o('PESCATARIAN', 'Fish, no meat', 'മീൻ മാത്രം'),
  ] },
  { key: 'cooking', icon: 'fast-food-outline', en: 'Cooking', ml: 'പാചകം', options: [
    o('LOVE', 'Loves to cook', 'പാചകം ഇഷ്ടമാണ്'), o('SOMETIMES', 'Cooks sometimes', 'ഇടയ്ക്ക് പാചകം ചെയ്യും'), o('LEARNING', 'Learning to cook', 'പാചകം പഠിക്കുന്നു'),
  ] },
  { key: 'exercise', icon: 'barbell-outline', en: 'Exercise', ml: 'വ്യായാമം', options: [
    o('DAILY', 'Works out daily', 'ദിവസവും വ്യായാമം'), o('OFTEN', 'Works out often', 'മിക്കപ്പോഴും വ്യായാമം'), o('SOMETIMES', 'Works out sometimes', 'ഇടയ്ക്ക് വ്യായാമം'), o('RARELY', 'Rarely works out', 'വ്യായാമം വല്ലപ്പോഴും'),
  ] },
  { key: 'pets', icon: 'paw-outline', en: 'Pets', ml: 'വളർത്തുമൃഗങ്ങൾ', options: [
    o('DOG', 'Have a dog', 'നായയുണ്ട്'), o('CAT', 'Have a cat', 'പൂച്ചയുണ്ട്'), o('OTHER', 'Have other pets', 'മറ്റ് വളർത്തുമൃഗങ്ങളുണ്ട്'), o('WANT', 'Want a pet', 'ഒന്നിനെ വളർത്തണം'),
    o('NONE', 'No pets', 'വളർത്തുമൃഗങ്ങളില്ല'), o('ALLERGIC', 'Allergic', 'അലർജിയുണ്ട്'),
  ] },
  { key: 'sleep', icon: 'moon-outline', en: 'Sleep', ml: 'ഉറക്കം', options: [
    o('EARLY', 'Early bird', 'നേരത്തെ എഴുന്നേൽക്കും'), o('NIGHT', 'Night owl', 'രാത്രി വൈകി ഉറങ്ങും'), o('DEPENDS', 'Sleep varies', 'ഉറക്കം ദിവസം പോലെ'),
  ] },
  { key: 'goingOut', icon: 'musical-notes-outline', en: 'Weekends', ml: 'വാരാന്ത്യം', options: [
    o('OUT', 'Weekends out with friends', 'വാരാന്ത്യം സുഹൃത്തുക്കളോടൊപ്പം'), o('MIX', 'Weekends out and in', 'വാരാന്ത്യം പുറത്തും വീട്ടിലും'), o('IN', 'Weekends at home', 'വാരാന്ത്യം വീട്ടിൽ'), o('TRAVEL', 'Weekends travelling', 'വാരാന്ത്യം യാത്രയിൽ'),
  ] },
  { key: 'personality', icon: 'person-circle-outline', en: 'Personality', ml: 'സ്വഭാവം', options: [
    o('INTROVERT', 'Introvert', 'അന്തർമുഖർ'), o('AMBIVERT', 'Ambivert', 'ഉഭയമുഖർ'), o('EXTROVERT', 'Extrovert', 'ബഹിർമുഖർ'),
  ] },
  { key: 'loveStyle', icon: 'gift-outline', en: 'How I show love', ml: 'സ്നേഹം കാണിക്കുന്ന വിധം', options: [
    o('WORDS', 'Shows love with words', 'വാക്കുകളിലൂടെ സ്നേഹം'), o('TIME', 'Shows love with time', 'സമയത്തിലൂടെ സ്നേഹം'), o('GIFTS', 'Shows love with gifts', 'സമ്മാനങ്ങളിലൂടെ സ്നേഹം'), o('ACTS', 'Shows love by helping', 'സഹായത്തിലൂടെ സ്നേഹം'), o('TOUCH', 'Shows love with hugs', 'ആലിംഗനത്തിലൂടെ സ്നേഹം'),
  ] },
  { key: 'texting', icon: 'chatbubbles-outline', en: 'Keeping in touch', ml: 'ബന്ധം നിലനിർത്തൽ', options: [
    o('TEXTER', 'Texts all day', 'ദിവസം മുഴുവൻ മെസേജ്'), o('CALLER', 'Prefers calls', 'ഫോൺ വിളി ഇഷ്ടം'), o('IN_PERSON', 'Better in person', 'നേരിട്ട് കാണുന്നതാണ് നല്ലത്'), o('SLOW', 'Slow to reply', 'മറുപടി വൈകും'),
  ] },
  { key: 'starSign', icon: 'star-outline', en: 'Star sign', ml: 'രാശി', options: [
    o('ARIES', 'Aries', 'മേടം'), o('TAURUS', 'Taurus', 'ഇടവം'), o('GEMINI', 'Gemini', 'മിഥുനം'), o('CANCER', 'Cancer', 'കർക്കടകം'), o('LEO', 'Leo', 'ചിങ്ങം'), o('VIRGO', 'Virgo', 'കന്നി'),
    o('LIBRA', 'Libra', 'തുലാം'), o('SCORPIO', 'Scorpio', 'വൃശ്ചികം'), o('SAGITTARIUS', 'Sagittarius', 'ധനു'), o('CAPRICORN', 'Capricorn', 'മകരം'), o('AQUARIUS', 'Aquarius', 'കുംഭം'), o('PISCES', 'Pisces', 'മീനം'),
  ] },
] as const;
export type Detail = (typeof DETAILS)[number];
export type DetailKey = Detail['key'];
export type Details = Partial<Record<DetailKey, string>>;

/**
 * Dating-preference filters: each names a profile answer and its list. A filter marked as a
 * dealbreaker hides everyone whose answer is not in the list, in both directions.
 */
export const FILTERS = {
  intention: INTENTIONS, relationshipType: RELATIONSHIP_TYPES, religion: RELIGIONS, languages: LANGUAGES,
  children: CHILDREN, familyPlans: FAMILY_PLANS, education: EDUCATION, politics: POLITICS, drinking: HABITS, smoking: HABITS,
} as const;
export type FilterKey = keyof typeof FILTERS;
export const FILTER_KEYS = Object.keys(FILTERS) as FilterKey[];
export const SENSITIVE_FIELDS = ['religion', 'politics'] as const;

export const REPORT_REASONS = [
  { id: 'UNDERAGE', en: 'Seems under 18', ml: '18 വയസ്സിൽ താഴെയെന്ന് തോന്നുന്നു' },
  { id: 'FAKE', en: 'Fake profile or scam', ml: 'വ്യാജ പ്രൊഫൈൽ അല്ലെങ്കിൽ തട്ടിപ്പ്' },
  { id: 'HARASSMENT', en: 'Harassment or threats', ml: 'ശല്യം അല്ലെങ്കിൽ ഭീഷണി' },
  { id: 'SEXUAL_CONTENT', en: 'Unwanted sexual content', ml: 'അനാവശ്യ ലൈംഗിക ഉള്ളടക്കം' },
  { id: 'OTHER', en: 'Something else', ml: 'മറ്റെന്തെങ്കിലും' },
] as const;

/** Shown to the user in their language, so keep the wording kind and actionable. */
export const PHOTO_REJECT_REASONS = [
  { id: 'NO_FACE', en: 'We need a clear photo of you', ml: 'നിങ്ങളുടെ വ്യക്തമായ ഫോട്ടോ വേണം' },
  { id: 'NOT_SAME_PERSON', en: 'This looks like a different person', ml: 'ഇത് മറ്റൊരാളാണെന്ന് തോന്നുന്നു' },
  { id: 'NUDITY', en: 'Nudity or sexual content', ml: 'നഗ്നത അല്ലെങ്കിൽ ലൈംഗിക ഉള്ളടക്കം' },
  { id: 'CHILD', en: 'Photos with children are not allowed', ml: 'കുട്ടികളുള്ള ഫോട്ടോകൾ അനുവദനീയമല്ല' },
  { id: 'CONTACT_INFO', en: 'Contains contact details or advertising', ml: 'കോൺടാക്റ്റ് വിവരങ്ങളോ പരസ്യമോ ഉണ്ട്' },
  { id: 'OTHER', en: 'Against our community rules', ml: 'ഞങ്ങളുടെ നിയമങ്ങൾക്ക് എതിരാണ്' },
] as const;

export const VERIFY_REJECT_REASONS = [
  { id: 'NOT_SAME_PERSON', en: "The selfie doesn't match your photos", ml: 'സെൽഫി നിങ്ങളുടെ ഫോട്ടോകളുമായി ചേരുന്നില്ല' },
  { id: 'WRONG_POSE', en: "The pose doesn't match the one we asked for", ml: 'ആവശ്യപ്പെട്ട പോസ് അല്ല' },
  { id: 'UNCLEAR', en: 'The selfie is blurry or too dark', ml: 'സെൽഫി വ്യക്തമല്ല അല്ലെങ്കിൽ ഇരുണ്ടതാണ്' },
] as const;

/** Picked at random per attempt, so an old photo of someone is unlikely to pass. */
export const VERIFY_POSES = [
  { id: 'TWO_FINGERS', en: 'Hold up two fingers beside your face', ml: 'മുഖത്തിനരികിൽ രണ്ട് വിരലുകൾ ഉയർത്തിപ്പിടിക്കുക' },
  { id: 'HAND_ON_HEAD', en: 'Put one hand on top of your head', ml: 'ഒരു കൈ തലയ്ക്ക് മുകളിൽ വയ്ക്കുക' },
  { id: 'THUMB_UP', en: 'Give a thumbs up beside your chin', ml: 'താടിക്കരികിൽ തള്ളവിരൽ ഉയർത്തിക്കാണിക്കുക' },
  { id: 'TOUCH_EAR', en: 'Touch your ear with one hand', ml: 'ഒരു കൈകൊണ്ട് ചെവിയിൽ തൊടുക' },
  { id: 'OPEN_PALM', en: 'Show an open palm beside your face', ml: 'മുഖത്തിനരികിൽ കൈപ്പത്തി തുറന്നു കാണിക്കുക' },
] as const;

/**
 * What each dating plan unlocks. Free, then four paid plans bought by the week or month.
 * `notesPerDay`: likes sent with a note (a comment). `rank`: how far up Discover and other
 * people's Likes the profile is shown. `weeklyBoosts`: free boosts each week (IST, from Monday).
 * `paidFilters`: dealbreakers on the advanced filters. Null means unlimited.
 */
export const PLANS = {
  FREE: { name: 'Free', likesPerDay: 10, notesPerDay: 3, seesIncomingLikes: false, paidFilters: false, undoPerDay: 1, rank: 0, standouts: 6, weeklyBoosts: 0 },
  STANDARD: { name: 'Standard', likesPerDay: 50, notesPerDay: 25, seesIncomingLikes: true, paidFilters: true, undoPerDay: null, rank: 1, standouts: 6, weeklyBoosts: 2 },
  PREMIUM: { name: 'Premium', likesPerDay: null, notesPerDay: 50, seesIncomingLikes: true, paidFilters: true, undoPerDay: null, rank: 2, standouts: 8, weeklyBoosts: 3 },
  PLATINUM: { name: 'Platinum', likesPerDay: null, notesPerDay: 100, seesIncomingLikes: true, paidFilters: true, undoPerDay: null, rank: 3, standouts: 10, weeklyBoosts: 4 },
  ELITE: { name: 'Elite', likesPerDay: null, notesPerDay: null, seesIncomingLikes: true, paidFilters: true, undoPerDay: null, rank: 4, standouts: 12, weeklyBoosts: 5 },
} as const satisfies Record<string, {
  name: string; likesPerDay: number | null; notesPerDay: number | null; seesIncomingLikes: boolean; paidFilters: boolean;
  undoPerDay: number | null; rank: number; standouts: number; weeklyBoosts: number;
}>;
/** The plans that can be bought, cheapest first. */
export const PAID_PLANS = ['STANDARD', 'PREMIUM', 'PLATINUM', 'ELITE'] as const;
export type PaidPlan = (typeof PAID_PLANS)[number];

/** Dealbreakers on these need a paid plan. Anyone can still prefer them (they then only nudge the order). */
export const PAID_FILTERS = ['height', 'languages', 'children', 'familyPlans', 'education', 'politics', 'drinking', 'smoking'] as const;

/** How long a plan runs. Plans end after their term; nothing renews by itself. */
export const TERMS = {
  '1W': { days: 7, months: 0, en: '1 week', ml: '1 ആഴ്ച' },
  '1M': { days: 0, months: 1, en: '1 month', ml: '1 മാസം' },
  '3M': { days: 0, months: 3, en: '3 months', ml: '3 മാസം' },
  '6M': { days: 0, months: 6, en: '6 months', ml: '6 മാസം' },
} as const;
export type Term = keyof typeof TERMS;
export const TERM_IDS = Object.keys(TERMS) as Term[];
export function addTerm(from: Date, term: Term) {
  const d = new Date(from), t = TERMS[term];
  d.setMonth(d.getMonth() + t.months); d.setDate(d.getDate() + t.days);
  return d;
}

/** Voice calls in the Calling area cost this many Sparks a minute (120 Sparks = 1 hour). */
export const SPARKS_PER_MINUTE = 2;
/** Video calls in the Calling area, a minute. */
export const VIDEO_SPARKS_PER_MINUTE = 3;
export const sparksPerMinute = (video: boolean) => (video ? VIDEO_SPARKS_PER_MINUTE : SPARKS_PER_MINUTE);

/**
 * How the rupees a caller spends on a minute are shared, in percent: the person who answered,
 * the platform charge (GST and Razorpay's fee come out of it) and running costs. The rest is profit.
 */
export const REVENUE_SPLIT = { earner: 20, platform: 20, running: 20 } as const;
export function splitPaise(value: number) {
  const part = (pct: number) => Math.floor((value * pct) / 100);
  const earner = part(REVENUE_SPLIT.earner), platform = part(REVENUE_SPLIT.platform), running = part(REVENUE_SPLIT.running);
  return { earner, platform, running, profit: value - earner - platform - running };
}
/** Earnings can be withdrawn by UPI from this amount. */
export const MIN_PAYOUT_INR = 100;
export const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/;

/**
 * KYC for people who take calls. A PAN is 5 letters, 4 digits and a letter; the 4th letter is P
 * on a personal PAN (C is a company, F a firm), and only a personal one can earn here.
 */
export const PAN = /^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/;
export const KYC_REJECT_REASONS = [
  { id: 'UNCLEAR', en: 'The PAN card photo is blurry, dark or cut off', ml: 'പാൻ കാർഡിന്റെ ഫോട്ടോ വ്യക്തമല്ല, ഇരുണ്ടതാണ് അല്ലെങ്കിൽ മുറിഞ്ഞുപോയി' },
  { id: 'DETAILS_MISMATCH', en: "The PAN number or name doesn't match the card", ml: 'പാൻ നമ്പറോ പേരോ കാർഡുമായി ചേരുന്നില്ല' },
  { id: 'NOT_SAME_PERSON', en: "The photo on the card doesn't match your verified photos", ml: 'കാർഡിലെ ഫോട്ടോ നിങ്ങളുടെ സ്ഥിരീകരിച്ച ഫോട്ടോകളുമായി ചേരുന്നില്ല' },
  { id: 'NOT_PAN', en: "That isn't a PAN card", ml: 'അത് പാൻ കാർഡ് അല്ല' },
  { id: 'PAN_INVALID', en: 'The Income Tax Department has no valid PAN with this number', ml: 'ഈ നമ്പറിൽ സാധുവായ പാൻ ആദായനികുതി വകുപ്പിലില്ല' },
] as const;

/**
 * Everything that can be bought, prices in rupees including GST. Sparks are only for the Calling
 * area; they buy nothing in dating. `priceInr` is the default: an owner can change any price on the
 * dashboard (stored in the `prices` table), so read the live price with `priceOf`, not this field.
 */
export const SKUS = {
  STANDARD_1W: { kind: 'PLAN', plan: 'STANDARD', term: '1W', priceInr: 99 },
  STANDARD_1M: { kind: 'PLAN', plan: 'STANDARD', term: '1M', priceInr: 299 },
  STANDARD_3M: { kind: 'PLAN', plan: 'STANDARD', term: '3M', priceInr: 699 },
  STANDARD_6M: { kind: 'PLAN', plan: 'STANDARD', term: '6M', priceInr: 1199 },
  PREMIUM_1W: { kind: 'PLAN', plan: 'PREMIUM', term: '1W', priceInr: 149 },
  PREMIUM_1M: { kind: 'PLAN', plan: 'PREMIUM', term: '1M', priceInr: 449 },
  PREMIUM_3M: { kind: 'PLAN', plan: 'PREMIUM', term: '3M', priceInr: 1049 },
  PREMIUM_6M: { kind: 'PLAN', plan: 'PREMIUM', term: '6M', priceInr: 1799 },
  PLATINUM_1W: { kind: 'PLAN', plan: 'PLATINUM', term: '1W', priceInr: 199 },
  PLATINUM_1M: { kind: 'PLAN', plan: 'PLATINUM', term: '1M', priceInr: 599 },
  PLATINUM_3M: { kind: 'PLAN', plan: 'PLATINUM', term: '3M', priceInr: 1399 },
  PLATINUM_6M: { kind: 'PLAN', plan: 'PLATINUM', term: '6M', priceInr: 2399 },
  ELITE_1W: { kind: 'PLAN', plan: 'ELITE', term: '1W', priceInr: 299 },
  ELITE_1M: { kind: 'PLAN', plan: 'ELITE', term: '1M', priceInr: 899 },
  ELITE_3M: { kind: 'PLAN', plan: 'ELITE', term: '3M', priceInr: 2099 },
  ELITE_6M: { kind: 'PLAN', plan: 'ELITE', term: '6M', priceInr: 3599 },
  BOOST_5: { kind: 'BOOST', count: 5, priceInr: 99 },
  BOOST_25: { kind: 'BOOST', count: 25, priceInr: 399 },
  BOOST_45: { kind: 'BOOST', count: 45, priceInr: 649 },
  BOUQUET_1: { kind: 'BOUQUET', count: 1, priceInr: 129 },
  BOUQUET_3: { kind: 'BOUQUET', count: 3, priceInr: 299 },
  BOUQUET_12: { kind: 'BOUQUET', count: 12, priceInr: 999 },
  SPARKS_399: { kind: 'SPARKS', count: 140, priceInr: 399 },
  SPARKS_699: { kind: 'SPARKS', count: 260, priceInr: 699 },
  SPARKS_1299: { kind: 'SPARKS', count: 520, priceInr: 1299 },
} as const satisfies Record<string,
  | { kind: 'PLAN'; plan: PaidPlan; term: Term; priceInr: number }
  | { kind: 'BOOST' | 'BOUQUET' | 'SPARKS'; count: number; priceInr: number }>;
export type Sku = keyof typeof SKUS;
export const skuOf = (plan: PaidPlan, term: Term) => `${plan}_${term}` as Sku;
export const BOOST_SKUS = ['BOOST_5', 'BOOST_25', 'BOOST_45'] as const satisfies readonly Sku[];
export const BOUQUET_SKUS = ['BOUQUET_1', 'BOUQUET_3', 'BOUQUET_12'] as const satisfies readonly Sku[];
export const SPARK_SKUS = ['SPARKS_399', 'SPARKS_699', 'SPARKS_1299'] as const satisfies readonly Sku[];
export const SKU_IDS = Object.keys(SKUS) as [Sku, ...Sku[]];
/** Live prices from the server, in rupees; anything missing is at its default. */
export type Prices = Partial<Record<Sku, number>>;
export const priceOf = (prices: Prices | undefined, sku: Sku) => prices?.[sku] ?? SKUS[sku].priceInr;
/** The highest price the dashboard accepts, in rupees. Razorpay's lowest is ₹1. */
export const MAX_PRICE_INR = 100_000;

/** Places to suggest for a first date. People can also type their own. */
export const DATE_IDEAS = [
  { id: 'chai', en: 'Chai at a thattukada', ml: 'തട്ടുകടയിൽ ഒരു ചായ' },
  { id: 'coffee', en: 'Coffee', ml: 'കാപ്പി' },
  { id: 'beach', en: 'A walk on the beach', ml: 'കടൽത്തീരത്ത് നടത്തം' },
  { id: 'film', en: 'A film', ml: 'ഒരു സിനിമ' },
  { id: 'lunch', en: 'Lunch', ml: 'ഉച്ചഭക്ഷണം' },
  { id: 'video', en: 'A video call first', ml: 'ആദ്യം ഒരു വീഡിയോ കോൾ' },
] as const;

export const LIMITS = {
  minAge: 18, maxAge: 80,
  maxPhotos: 6, maxPhotoBytes: 10 * 1024 * 1024,
  maxPrompts: 3, promptAnswer: 200, bio: 300, name: 40,
  likeComment: 200, message: 2000, reportDetails: 1000,
  minDistanceKm: 10, maxDistanceKm: 600,
  minHeightCm: 120, maxHeightCm: 220, work: 60, hiddenWords: 20, hiddenWord: 30,
  chatPhotos: 6, voiceMs: 120_000, maxVoiceBytes: 3 * 1024 * 1024, datePlace: 80, duoLine: 120, maxDuos: 3,
  roomName: 40, roomMembers: 12, boostMinutes: 60, ringSeconds: 45,
  /** Avatars drawn a day per person (each one is a paid image request). */
  avatarsPerDay: 3,
  /** A video call drops to voice when someone's camera stays blocked by the face check this long. */
  videoBlockedSeconds: 30,
  /** How often an app on a connected call tells the server so. Paid calls that go quiet are ended. */
  callAliveSeconds: 20,
} as const;
