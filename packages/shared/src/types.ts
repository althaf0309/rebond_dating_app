import type { z } from 'zod';
import type {
  CHILDREN, DISTRICTS, EDUCATION, FAMILY_PLANS, GENDERS, HABITS, POLITICS, RELATIONSHIP_TYPES, RELIGIONS, INTENTIONS, INTERESTS, KYC_REJECT_REASONS, LANGUAGES, PHOTO_REJECT_REASONS, PLANS, PROMPTS, REPORT_REASONS, VERIFY_POSES, VERIFY_REJECT_REASONS,
} from './catalog';
import type { Details, PaidPlan, Sku } from './catalog';
import type { filtersSchema, likeSchema, preferencesSchema, profileUpdateSchema, settingsSchema } from './schemas';

export type Gender = (typeof GENDERS)[number]['id'];
export type Plan = keyof typeof PLANS;
export type ProfileUpdate = z.infer<typeof profileUpdateSchema>;
export type PreferencesInput = z.infer<typeof preferencesSchema>;
export type Filters = z.infer<typeof filtersSchema>;
export type Preferences = Omit<PreferencesInput, 'filters'> & { filters: Filters };
export type Settings = Required<z.infer<typeof settingsSchema>>;
export type LikeInput = z.infer<typeof likeSchema>;

export type MissingStep = 'dateOfBirth' | 'basics' | 'preferences' | 'photos' | 'prompts';
export interface Photo { id: string; url: string }
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface OwnPhoto extends Photo { status: ReviewStatus; rejectReason: (typeof PHOTO_REJECT_REASONS)[number]['id'] | null }
export type Pose = (typeof VERIFY_POSES)[number]['id'];
export interface VerificationState { status: 'NONE' | ReviewStatus; rejectReason: (typeof VERIFY_REJECT_REASONS)[number]['id'] | null }
export type KycRejectReason = (typeof KYC_REJECT_REASONS)[number]['id'];
/** Identity check for taking paid calls. Only the last 4 characters of the PAN ever go back to the person. */
export interface KycState {
  status: 'NONE' | ReviewStatus; rejectReason: KycRejectReason | null; panLast4: string | null; name: string | null;
  /** From the automatic PAN check: false means the PAN is not linked to Aadhaar (inoperative). Null: not checked. */
  aadhaarLinked: boolean | null;
}
export interface PromptAnswer { id: string; promptId: (typeof PROMPTS)[number]['id']; answer: string }

export type PublicProfile = {
  userId: string; name: string; age: number; gender: Gender; bio: string; verified: boolean;
  districtId: (typeof DISTRICTS)[number]['id']; intention: (typeof INTENTIONS)[number]['id'];
  languages: (typeof LANGUAGES)[number]['id'][]; interests: (typeof INTERESTS)[number]['id'][];
  photos: Photo[]; prompts: PromptAnswer[];
  /** Rounded down to the hour; null when they hide it. */
  lastActiveAt: string | null;
} & About;
type Id<T extends readonly { id: string }[]> = T[number]['id'] | null;
export interface About {
  heightCm: number | null; work: string | null; education: Id<typeof EDUCATION>; relationshipType: Id<typeof RELATIONSHIP_TYPES>;
  children: Id<typeof CHILDREN>; familyPlans: Id<typeof FAMILY_PLANS>; drinking: Id<typeof HABITS>; smoking: Id<typeof HABITS>;
  religion: Id<typeof RELIGIONS>; politics: Id<typeof POLITICS>;
  /** More about you (DETAILS): only the answered ones. */
  details: Details;
}
export type Me = Omit<PublicProfile, 'name' | 'age' | 'gender' | 'districtId' | 'intention' | 'photos' | 'lastActiveAt'> & {
  [K in 'name' | 'age' | 'gender' | 'districtId' | 'intention']: PublicProfile[K] | null;
} & { phone: string; plan: Plan; photos: OwnPhoto[]; verification: VerificationState; discoverable: boolean; preferences: Preferences | null; missing: MissingStep[];
  settings: Settings; sensitiveConsent: boolean;
  planExpiresAt: string | null; boostUntil: string | null; boosts: number; bouquets: number;
  callsFrom: string | null; callsUntil: string | null;
  /** Free boosts left this week from the plan, used before bought ones. */
  freeBoostsLeft: number;
  /** Calling area: Sparks to spend on calls, and whether others can call you. */
  sparks: number; talkAvailable: boolean;
  /** Earned answering paid calls and not yet withdrawn, in paise. */
  earningsPaise: number;
  /** Approved KYC is needed to take calls and to withdraw. */
  kyc: KycState;
  /** The illustrated avatar shown in the Calling area instead of photos. Needed to take calls. */
  avatar: AvatarState;
};
/** PENDING: being drawn. FAILED: the last try failed; `photo` may still be an older avatar. */
export interface AvatarState { status: 'NONE' | 'PENDING' | 'READY' | 'FAILED'; photo: Photo | null }

export interface Tokens { accessToken: string; refreshToken: string }
/** Null means unlimited. Notes are likes sent with a comment. */
export interface LikeResult { matched: boolean; roomId: string | null; likesLeft: number | null; notesLeft: number | null }
export interface DiscoverResult { profiles: PublicProfile[]; likesLeft: number | null; notesLeft: number | null }
/** `fit` is how well they match your preferences, 0-1, for sorting by "Your type". */
export interface IncomingLike {
  profile: PublicProfile; targetType: 'PHOTO' | 'PROMPT'; targetId: string; comment: string | null; createdAt: string; fit: number;
  /** Sent with a bouquet; `priority` is the sender's plan rank (0 on Free). Both sort first. */
  bouquet: boolean; priority: number;
}
/** A bouquet the person hasn't been shown yet; `gender` picks who is drawn proposing. */
export interface BouquetNote { likeId: string; name: string; gender: Gender }
/** Profile area: people you liked (matched: you match now) and people you passed. */
export interface SentLike { profile: PublicProfile; at: string; bouquet: boolean; matched: boolean }
export interface PassedProfile { profile: PublicProfile; at: string }
/** Your own profile exactly as others see it, and what keeps part of it, or all of it, out of sight. */
export interface ProfilePreview {
  profile: PublicProfile;
  /** Photos not yet approved (or rejected): left out of what others see. */
  hiddenPhotos: number;
  /** Why nobody can find you in Discover right now; empty when they can. */
  hidden: ('NO_APPROVED_PHOTO' | 'NOT_DISCOVERABLE' | 'INCOMPLETE')[];
}
export interface StandoutsResult { profiles: PublicProfile[]; refreshesAt: string }
/**
 * `locked` is true when the plan only reveals the count; `likes` then holds just the bouquets
 * (or null when there are none).
 */
/** On the free plan: only a heavily blurred photo, so who sent it cannot be worked out. */
export interface BlurredLike { id: string; photoUrl: string | null; createdAt: string }
/** `locked`: free plan. `likes` then holds bouquets only, and `blurred` everyone else. */
export interface IncomingLikes { count: number; likes: IncomingLike[] | null; locked: boolean; blurred: BlurredLike[] }
export type MessageKind = 'TEXT' | 'PHOTO' | 'VOICE' | 'DATE';
export interface DateSuggestion { place: string; at: string; status: 'PENDING' | 'ACCEPTED' | 'DECLINED' }
export interface Message {
  id: string; roomId: string; senderId: string; clientId: string; kind: MessageKind; body: string; createdAt: string;
  /** PHOTO and VOICE: a short-lived link to the file. */
  mediaUrl: string | null; durationMs: number | null; date: DateSuggestion | null;
}
/** A past date this person has not said whether they went on. */
export interface Checkin { messageId: string; place: string; at: string }
export interface RoomSummary {
  id: string; createdAt: string; unread: number; lastMessage: Message | null;
  otherReadAt: string | null; other: PublicProfile; hidden: boolean;
  /** When the other person is open for calls right now, until when. */
  otherCallsUntil: string | null;
}
/** Enough to show someone in a list. */
export interface Person { userId: string; name: string; age: number; photo: Photo | null; verified: boolean }
/** Duo chats (four people) and private rooms. */
export interface GroupSummary {
  id: string; type: 'DUO' | 'GROUP'; name: string; ownerId: string | null; closedAt: string | null; createdAt: string;
  members: Person[]; lastMessage: Message | null; unread: number; hidden: boolean;
}
export interface RoomInviteSummary { id: string; roomId: string; roomName: string; memberCount: number; from: Person; createdAt: string }
export interface GroupsResult { rooms: GroupSummary[]; invites: RoomInviteSummary[] }
export interface DuoSummary { id: string; line: string; partner: Person; createdAt: string }
/** `fromDuoId` is the duo of yours this pair fits; liking sends from it. */
export interface DuoCard { id: string; line: string; members: [PublicProfile, PublicProfile]; likedYou: boolean; fromDuoId: string }
export interface DuoCode { code: string; expiresAt: string }
export interface DuosResult { mine: DuoSummary[]; discover: DuoCard[] }
export interface DuoLikeResult { matched: boolean; roomId: string | null }
export interface CallInfo {
  id: string; video: boolean; status: 'RINGING' | 'ANSWERED' | 'MISSED' | 'DECLINED'; outgoing: boolean; other: Person;
  createdAt: string; answeredAt: string | null; endedAt: string | null;
  /** A paid call in the Calling area, and the Sparks it cost the caller. */
  talk: boolean; sparks: number;
  /** What you earned from it, in paise, when you answered a paid call; otherwise 0. */
  earnedPaise: number;
}
/** Calling area: people who switched on calls, and your private chats there. */
export interface PayoutInfo {
  /** amountPaise left their earnings; tdsPaise of it is tax deducted at source; netPaise is what is sent to them. */
  id: string; amountPaise: number; tdsPaise: number; netPaise: number; upiId: string;
  /** REQUESTED: waiting for review. SENDING: with RazorpayX. REJECTED and FAILED gave the amount back. */
  status: 'REQUESTED' | 'SENDING' | 'PAID' | 'REJECTED' | 'FAILED';
  /** UPI reference (UTR) when paid; the reason when rejected or failed. */
  reference: string | null; createdAt: string; decidedAt: string | null;
}
/** Money earned answering Calling-area calls, in paise. */
export interface Earnings {
  availablePaise: number; requestedPaise: number; paidPaise: number; totalPaise: number; minPayoutPaise: number; payouts: PayoutInfo[];
  tds: TdsInfo;
}
/**
 * Tax deducted at source on withdrawals. Nothing is deducted until this financial year's
 * withdrawals pass the threshold; then it is caught up on the whole year at the rate.
 * nextTdsPaise is what withdrawing everything available now would deduct.
 */
export interface TdsInfo {
  section: string; ratePct: number; thresholdPaise: number; year: string;
  yearGrossPaise: number; yearTdsPaise: number; nextTdsPaise: number;
  /** Their PAN is not linked to Aadhaar: TDS is at the higher no-PAN rate, with no threshold. ratePct is that rate. */
  panInoperative: boolean;
}
export interface AdminPayout extends PayoutInfo { person: PersonSummary; adminName: string | null; providerStatus: string | null; providerPayoutId: string | null }
/** razorpayx: payouts can be sent through RazorpayX. autoMaxInr: sent without review up to this a person a day (0: never). */
export interface AdminPayouts { razorpayx: boolean; autoMaxInr: number; payouts: AdminPayout[] }
export interface RevenueSplit { valuePaise: number; earnerPaise: number; platformPaise: number; runningPaise: number; profitPaise: number }
/** The money side, for administrators. Sales are what people paid; calls are Sparks spent and how that value is shared. */
export interface AdminRevenue {
  from: string; to: string;
  sales: { plansPaise: number; boostsPaise: number; bouquetsPaise: number; sparksPaise: number; orders: number };
  calls: RevenueSplit & { count: number; minutes: number; voiceMinutes: number; videoMinutes: number };
  /** paidPaise includes paidTdsPaise: TDS kept back from those payouts, to deposit with the government. */
  payouts: { requestedPaise: number; sendingPaise: number; paidPaise: number; paidTdsPaise: number; requestedCount: number };
  /** Bought and not yet spent: owed in calls, not yet earned. */
  unspent: { sparks: number; valuePaise: number };
  /** Earned by people who answer, not yet requested. */
  earningsHeldPaise: number;
}
/** One withdrawal with TDS, for the quarterly TDS return (Form 26Q). The date is when the TDS was deducted. */
export interface TdsEntry {
  payoutId: string; userId: string; name: string | null; pan: string | null; date: string;
  grossPaise: number; tdsPaise: number; status: PayoutInfo['status'];
  /** The rate it was deducted at; panInoperative: their PAN is not linked to Aadhaar now. */
  ratePct: number; panInoperative: boolean;
}
/** TDS deducted in a month, and the date it must be paid to the government by. */
export interface TdsMonth { month: string; grossPaise: number; tdsPaise: number; dueDate: string }
/** A quarter of TDS (Q1 is April to June), for administrators. Full PANs, so viewing it is audited. */
export interface AdminTds {
  year: string; quarter: 1 | 2 | 3 | 4; section: string; ratePct: number; thresholdPaise: number; years: string[];
  months: TdsMonth[]; entries: TdsEntry[]; totals: { grossPaise: number; tdsPaise: number; people: number };
}
export interface TalkChat { id: string; other: Person; lastMessage: Message | null; unread: number; createdAt: string; otherAvailable: boolean }
export interface TalkResult { available: Person[]; chats: TalkChat[] }
export interface OrderStart {
  orderId: string; amountInr: number;
  /** TEST: no payment provider is set up, so the app shows a test checkout (never in production). */
  provider: 'RAZORPAY' | 'TEST';
  /**
   * checkoutPath: a page on this API that runs Razorpay Checkout in the phone's browser. Add the
   * app's return link as `&r=`; the page sends people back there with `status=paid` or `cancelled`.
   */
  razorpay: { keyId: string; orderId: string; checkoutPath: string } | null;
}
export interface OrderState { id: string; sku: string; status: 'CREATED' | 'PAID' | 'FAILED' }

export interface ServerEvents {
  'message:new': (m: Message) => void;
  /** A suggested date was answered. */
  'message:updated': (m: Message) => void;
  'message:read': (e: { roomId: string; userId: string; readAt: string }) => void;
  'match:new': (e: { roomId: string }) => void;
  'match:ended': (e: { roomId: string }) => void;
  /** Someone sent you a bouquet: the app plays the proposal animation. */
  'bouquet:new': (e: BouquetNote) => void;
  typing: (e: { roomId: string; userId: string }) => void;
  /** Something about the signed-in account changed, such as a photo being approved. */
  'account:updated': (e: Record<string, never>) => void;
  /** Duo, private room or invite lists changed. */
  'groups:updated': (e: Record<string, never>) => void;
  'call:incoming': (e: { call: CallInfo }) => void;
  'call:answered': (e: { callId: string }) => void;
  /** `reason` NO_SPARKS: the caller's Sparks ran out. */
  'call:ended': (e: { callId: string; status: CallInfo['status']; reason?: 'NO_SPARKS' }) => void;
  /** Calling area lists changed (someone became available, a new chat). */
  'talk:updated': (e: Record<string, never>) => void;
  /** WebRTC offer, answer or ICE candidate, passed through from the other person. */
  'call:signal': (e: { callId: string; data: unknown }) => void;
  /** A video call became a voice call: someone's camera stayed blocked by the face check. */
  'call:voice': (e: { callId: string }) => void;
  /** The other person took a screenshot (iPhone can only report it, not stop it). */
  screenshot: (e: { roomId: string | null; callId: string | null; name: string }) => void;
}
export interface ClientEvents {
  typing: (e: { roomId: string }) => void;
  'call:signal': (e: { callId: string; data: unknown }) => void;
}

// Moderation dashboard
/** OWNER: everything, and the only role that manages staff. ADMIN: everything else. MODERATOR: review queues and reports. */
export type AdminRole = 'MODERATOR' | 'ADMIN' | 'OWNER';
export interface AdminMe { id: string; name: string; email: string; role: AdminRole }

/** The dashboard's first page. `money` is null for moderators. */
export interface AdminOverview {
  users: { total: number; new7d: number; new30d: number; activeToday: number; verified: number; kyc: number; takingCalls: number; paid: number; banned: number };
  queues: AdminCounts;
  money: null | {
    todayPaise: number; monthPaise: number; last30Paise: number;
    /** The last 30 days in IST, oldest first: plans, and everything else (boosts, bouquets, Sparks). */
    daily: { day: string; plansPaise: number; otherPaise: number }[];
    paidByPlan: { plan: PaidPlan; active: number }[]; expiring7d: number;
    callsToday: number; callMinutesToday: number; payoutsToSendPaise: number; payoutsToSend: number;
  };
}
/** One account in the Users and Subscriptions lists. Phone numbers are shown only as their last 4 digits. */
export interface AdminUserRow {
  userId: string; name: string | null; age: number | null; gender: Gender | null; phoneHint: string | null; photo: string | null;
  status: PersonDetail['status']; plan: Plan; planActive: boolean; planExpiresAt: string | null;
  verified: boolean; kyc: KycState['status']; takingCalls: boolean; sparks: number; earningsPaise: number; spentPaise: number;
  joinedAt: string; lastActiveAt: string;
}
export interface AdminUsers { rows: AdminUserRow[]; total: number; next: string | null }
export interface AdminSubscriptions {
  plans: { plan: PaidPlan; active: number; income30dPaise: number }[];
  active: number; expiring7d: number; rows: AdminUserRow[];
}
export interface AdminOrder {
  id: string; sku: string; kind: 'PLAN' | 'BOOST' | 'BOUQUET' | 'SPARKS'; amountPaise: number; status: 'CREATED' | 'PAID' | 'FAILED';
  provider: string; providerOrderId: string | null; providerPaymentId: string | null; createdAt: string; paidAt: string | null;
  person: { userId: string; name: string | null };
}
export interface AdminOrders { rows: AdminOrder[]; next: string | null; paidPaise: number; paidCount: number }
export interface AdminCall {
  id: string; caller: { userId: string; name: string | null }; callee: { userId: string; name: string | null }; video: boolean;
  status: string; minutes: number; sparks: number; valuePaise: number; earnerPaise: number; profitPaise: number; createdAt: string;
}
export interface AdminCalls {
  days: number; rows: AdminCall[]; totals: { count: number; minutes: number; valuePaise: number; earnerPaise: number; profitPaise: number };
  top: { userId: string; name: string | null; calls: number; minutes: number; earnedPaise: number }[];
}
/** How the server is set up, for administrators. Never contains a secret. */
export interface AdminSettings {
  environment: string; otp: string; razorpay: boolean; razorpayWebhook: boolean; razorpayx: boolean; razorpayxWebhook: boolean; autoPayoutMaxInr: number;
  cashfree: 'off' | 'sandbox' | 'production'; cashfreeSigned: boolean; minPayoutInr: number;
  tds: { section: string; ratePct: number; thresholdInr: number; noPanRatePct: number };
  prices: PriceRow[];
}
/** One item's live price. updatedAt and updatedBy are null while it is at the catalog default. */
export interface PriceRow { sku: Sku; priceInr: number; defaultInr: number; updatedAt: string | null; updatedBy: string | null }
export interface StaffMember { id: string; name: string; email: string; role: AdminRole; disabled: boolean; createdAt: string; lastLoginAt: string | null }
/** Shown once, when a staff account is made or its sign-in is reset. */
export interface StaffSecret { member: StaffMember; password: string; authenticatorKey: string; otpauthUrl: string }
export interface AdminCounts { reports: number; photos: number; verifications: number; payouts: number; kyc: number }
export interface PersonSummary { userId: string; name: string | null; age: number | null; verified: boolean; photos: OwnPhoto[] }
export interface PhotoTask { id: string; url: string; createdAt: string; person: PersonSummary }
export interface VerificationTask { id: string; url: string; pose: Pose; createdAt: string; person: PersonSummary }
/**
 * A PAN card to check. `pan` is shown in full only while it waits for review. `dateOfBirth` is the
 * profile's, which the person confirmed matches the card. `otherAccounts` counts other accounts
 * that sent the same PAN before, a warning sign.
 */
export interface KycTask {
  id: string; url: string; pan: string; name: string; dateOfBirth: string; createdAt: string; otherAccounts: number; person: PersonSummary;
  /** The automatic check against Income Tax records (Cashfree). Null when it was not run. */
  check: PanCheck | null;
  /** Whether the automatic check is set up, so it can be run again. */
  canCheck: boolean;
}
/**
 * Cashfree's answer. nameMatch: DIRECT_MATCH, GOOD_PARTIAL_MATCH, MODERATE_PARTIAL_MATCH,
 * POOR_PARTIAL_MATCH or NO_MATCH. aadhaar: Y linked, R not linked, NA not applicable.
 * error: why the check could not be done, when it could not.
 */
export interface PanCheck {
  panStatus: string | null; registeredName: string | null; nameMatch: string | null; nameScore: number | null;
  aadhaar: string | null; checkedAt: string; error: string | null;
}
export interface ReportSummary {
  id: string; reason: (typeof REPORT_REASONS)[number]['id']; createdAt: string; status: 'OPEN' | 'DISMISSED' | 'ACTIONED';
  reportedId: string; reportedName: string | null; openAgainst: number;
}
export interface ReportDetail extends ReportSummary {
  details: string | null; note: string | null; reporterId: string;
  evidence: {
    profile: { name?: string; bio?: string; prompts: string[]; photoIds: string[] };
    messages: { senderId: string; body: string; createdAt: string }[];
  };
}
export interface PersonDetail extends PersonSummary {
  status: 'ACTIVE' | 'UNDERAGE' | 'BANNED' | 'DELETED'; phoneHint: string | null; createdAt: string; bio: string; prompts: PromptAnswer[];
  reports: ReportSummary[]; history: AuditEntry[];
  /** Plan, money and calls; null for moderators. */
  account: null | {
    plan: Plan; planActive: boolean; planExpiresAt: string | null; kyc: KycState['status']; takingCalls: boolean;
    sparks: number; earningsPaise: number; spentPaise: number; orders: AdminOrder[];
  };
}
export interface AuditEntry { id: string; admin: string; action: string; targetId: string; details: Record<string, unknown>; createdAt: string }
