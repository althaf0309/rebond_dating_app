import { z } from 'zod';
import {
  CHILDREN, DETAILS, DetailKey, DISTRICTS, MAX_PRICE_INR, PAID_PLANS, SKU_IDS, EDUCATION, FAMILY_PLANS, FILTERS, FilterKey, GENDERS, HABITS, POLITICS, RELATIONSHIP_TYPES, RELIGIONS, INTENTIONS, INTERESTS, KYC_REJECT_REASONS, LANGUAGES, LIMITS, PAN, PHOTO_REJECT_REASONS, PROMPTS, REPORT_REASONS, UPI_ID, VERIFY_REJECT_REASONS,
} from './catalog';

const ids = <T extends readonly { id: string }[]>(list: T) =>
  z.enum(list.map((x) => x.id) as [T[number]['id'], ...T[number]['id'][]]);
const uniqueList = <S extends z.ZodType>(item: S, min: number, max: number) =>
  z.array(item).min(min).max(max).refine((v) => new Set(v).size === v.length, 'Duplicate values');
const text = (max: number) => z.string().trim().min(1).max(max);

/** More about you: any of the details, each an option id, or null to clear it. Others are kept. */
export const detailsSchema = z.object(Object.fromEntries(DETAILS.map((d) => [d.key, z.enum(d.options.map((x) => x.id) as [string, ...string[]]).nullable()])) as Record<DetailKey, z.ZodNullable<z.ZodEnum<Record<string, string>>>>).partial().strict();

/** Accepts "98765 43210" or "+91 98765 43210"; always outputs +91XXXXXXXXXX. */
export const phoneSchema = z.string().transform((v, ctx) => {
  const m = v.replace(/[\s-]/g, '').match(/^(?:\+?91)?([6-9]\d{9})$/);
  if (!m) { ctx.addIssue({ code: 'custom', message: 'Enter a valid Indian mobile number' }); return z.NEVER; }
  return `+91${m[1]}`;
});

export const otpRequestSchema = z.object({ phone: phoneSchema });
export const otpVerifySchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/) });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });

export const dobSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().startsWith(s) && d.getUTCFullYear() >= 1900 && +d < Date.now();
}, 'Enter a real date');
export const dobBodySchema = z.object({ dateOfBirth: dobSchema });

export const profileUpdateSchema = z.object({
  name: text(LIMITS.name),
  gender: ids(GENDERS),
  bio: z.string().trim().max(LIMITS.bio),
  districtId: ids(DISTRICTS),
  intention: ids(INTENTIONS),
  languages: uniqueList(ids(LANGUAGES), 1, LANGUAGES.length),
  interests: uniqueList(ids(INTERESTS), 0, 8),
  discoverable: z.boolean(),
  heightCm: z.number().int().min(LIMITS.minHeightCm).max(LIMITS.maxHeightCm).nullable(),
  work: z.string().trim().max(LIMITS.work).nullable(),
  education: ids(EDUCATION).nullable(),
  relationshipType: ids(RELATIONSHIP_TYPES).nullable(),
  children: ids(CHILDREN).nullable(),
  familyPlans: ids(FAMILY_PLANS).nullable(),
  drinking: ids(HABITS).nullable(),
  smoking: ids(HABITS).nullable(),
  /** Religion and politics are saved only with consent: send `sensitiveConsent: true` the first time. */
  religion: ids(RELIGIONS).nullable(),
  politics: ids(POLITICS).nullable(),
  details: detailsSchema,
  sensitiveConsent: z.literal(true),
}).partial().strict();

type List = readonly { id: string }[];
const filter = <T extends List>(list: T) => z.object({ values: uniqueList(ids(list), 1, list.length), dealbreaker: z.boolean() }).strict();
const filterShape = Object.fromEntries(Object.entries(FILTERS).map(([k, list]) => [k, filter(list)])) as unknown as { [K in FilterKey]: ReturnType<typeof filter<(typeof FILTERS)[K]>> };
export const filtersSchema = z.object({
  ...filterShape,
  height: z.object({
    min: z.number().int().min(LIMITS.minHeightCm).max(LIMITS.maxHeightCm),
    max: z.number().int().min(LIMITS.minHeightCm).max(LIMITS.maxHeightCm),
    dealbreaker: z.boolean(),
  }).strict().refine((h) => h.min <= h.max, 'Minimum height is above maximum height'),
}).partial().strict();

export const preferencesSchema = z.object({
  interestedIn: uniqueList(ids(GENDERS), 1, GENDERS.length),
  minAge: z.number().int().min(LIMITS.minAge).max(LIMITS.maxAge),
  maxAge: z.number().int().min(LIMITS.minAge).max(LIMITS.maxAge),
  maxDistanceKm: z.number().int().min(LIMITS.minDistanceKm).max(LIMITS.maxDistanceKm),
  /** Left out, the saved filters are kept. */
  filters: filtersSchema.optional(),
}).strict().refine((p) => p.minAge <= p.maxAge, { message: 'Minimum age is above maximum age', path: ['minAge'] });

export const settingsSchema = z.object({
  showLastActive: z.boolean(),
  readReceipts: z.boolean(),
  commentFilter: z.boolean(),
  hiddenWords: uniqueList(z.string().trim().toLowerCase().min(2).max(LIMITS.hiddenWord), 0, LIMITS.hiddenWords),
  notifyLikes: z.boolean(),
  notifyMatches: z.boolean(),
  notifyMessages: z.boolean(),
}).partial().strict();

export const promptsSchema = z.object({
  prompts: z.array(z.object({ promptId: ids(PROMPTS), answer: text(LIMITS.promptAnswer) }))
    .min(1).max(LIMITS.maxPrompts)
    .refine((v) => new Set(v.map((p) => p.promptId)).size === v.length, 'Use each prompt once'),
});
export const photoOrderSchema = z.object({ photoIds: uniqueList(z.uuid(), 1, LIMITS.maxPhotos) });

export const likeSchema = z.object({
  toUserId: z.uuid(),
  targetType: z.enum(['PHOTO', 'PROMPT']),
  targetId: z.uuid(),
  comment: text(LIMITS.likeComment).optional(),
  /** Spends one bouquet: the like is shown first, even to people on the free plan. */
  bouquet: z.boolean().optional(),
});
export const userRefSchema = z.object({ userId: z.uuid() });
/** clientId makes a retried send idempotent. */
export const messageSchema = z.object({ clientId: z.uuid(), body: text(LIMITS.message) });
export const reportSchema = z.object({
  userId: z.uuid(),
  reason: ids(REPORT_REASONS),
  details: z.string().trim().max(LIMITS.reportDetails).optional(),
  alsoBlock: z.boolean().default(true),
});

export const dateSuggestSchema = z.object({
  clientId: z.uuid(),
  place: text(LIMITS.datePlace),
  /** ISO time; must be in the future, within 60 days. */
  at: z.iso.datetime({ offset: true }).refine((v) => { const t = Date.parse(v); return t > Date.now() - 60_000 && t < Date.now() + 60 * 86_400_000; }, 'Pick a time in the next 60 days'),
});
export const photoMessageSchema = z.object({ clientId: z.uuid() });
export const voiceMessageSchema = z.object({ clientId: z.uuid(), durationMs: z.coerce.number().int().min(300).max(LIMITS.voiceMs) });
export const dateReplySchema = z.object({ accept: z.boolean() });
export const checkinSchema = z.object({ met: z.boolean() });
export const hideSchema = z.object({ hidden: z.boolean() });
export const roomCreateSchema = z.object({ name: text(LIMITS.roomName), invite: uniqueList(z.uuid(), 0, LIMITS.roomMembers - 1) });
export const inviteSchema = z.object({ userIds: uniqueList(z.uuid(), 1, LIMITS.roomMembers - 1) });
export const inviteReplySchema = z.object({ accept: z.boolean() });
export const duoJoinSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, 'Enter the 6-character code') });
export const duoLineSchema = z.object({ line: z.string().trim().max(LIMITS.duoLine) });
export const duoLikeSchema = z.object({ fromDuoId: z.uuid(), toDuoId: z.uuid() });
export const callTimesSchema = z.object({
  /** Open for calls from now (or `from`) until `until`; null closes calls. */
  from: z.iso.datetime({ offset: true }).nullable().optional(),
  until: z.iso.datetime({ offset: true }).nullable(),
}).refine((v) => !v.until || Date.parse(v.until) > Date.now(), 'Pick a time later today').refine((v) => !v.until || !v.from || Date.parse(v.from) < Date.parse(v.until), 'Start before the end');
/** `talk`: a paid call in the Calling area, to someone who switched on calls. Otherwise a free call with a match. */
export const callStartSchema = z.object({ userId: z.uuid(), video: z.boolean(), talk: z.boolean().default(false) });
export const talkAvailabilitySchema = z.object({ available: z.boolean() });
export const talkChatSchema = z.object({ userId: z.uuid() });
/**
 * Sent as form fields with the PAN card photo. The date of birth must match the profile's; consent
 * is the checkbox agreeing to share the PAN for KYC and tax.
 */
export const kycSubmitSchema = z.object({
  pan: z.string().trim().toUpperCase().regex(PAN, 'Enter your personal PAN, like ABCPE1234F'),
  name: z.string().trim().min(2).max(100).regex(/^[A-Za-z][A-Za-z .'-]*$/, 'Enter your name as printed on the card').transform((s) => s.replace(/\s+/g, ' ').toUpperCase()),
  dateOfBirth: dobSchema,
  consent: z.literal('true'),
});
export const payoutRequestSchema = z.object({ upiId: z.string().trim().max(320).regex(UPI_ID, 'Enter a UPI ID like name@bank') });
/**
 * SEND: pay it through RazorpayX. PAID: you paid it by hand; reference is the UPI reference (UTR).
 * REJECT: reference is the reason, which the person sees.
 */
export const payoutDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('SEND') }),
  z.object({ action: z.enum(['PAID', 'REJECT']), reference: z.string().trim().min(3).max(120) }),
]);
/** expectedInr is the price the person was shown; if it has changed since, the order is refused (PRICE_CHANGED). */
export const orderSchema = z.object({ sku: z.enum(SKU_IDS), expectedInr: z.number().int().positive().optional() });
/** New prices in whole rupees for the items that change, and why (kept in the audit log). */
export const priceUpdateSchema = z.object({
  prices: z.partialRecord(z.enum(SKU_IDS), z.number().int().min(1).max(MAX_PRICE_INR)).refine((p) => Object.keys(p).length > 0, 'Change at least one price'),
  note: text(500),
});
export const razorpayVerifySchema = z.object({
  razorpay_order_id: z.string().max(100), razorpay_payment_id: z.string().max(100), razorpay_signature: z.string().max(200),
});

const approve = z.object({ approve: z.literal(true) });
export const photoReviewSchema = z.union([approve, z.object({ approve: z.literal(false), reason: ids(PHOTO_REJECT_REASONS) })]);
export const verificationReviewSchema = z.union([approve, z.object({ approve: z.literal(false), reason: ids(VERIFY_REJECT_REASONS) })]);
/**
 * Changing someone's plan by hand, for support or goodwill. GIVE starts the plan today, or adds
 * to it when they already have that plan. END returns them to Free now. The note is audited.
 */
export const planChangeSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('GIVE'), plan: z.enum(PAID_PLANS), days: z.number().int().min(1).max(366), note: text(500) }),
  z.object({ action: z.literal('END'), note: text(500) }),
]);
export const staffRoleSchema = z.enum(['MODERATOR', 'ADMIN', 'OWNER']);
export const staffCreateSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200), name: text(80), role: staffRoleSchema });
export const staffUpdateSchema = z.object({ role: staffRoleSchema.optional(), disabled: z.boolean().optional() })
  .refine((v) => v.role !== undefined || v.disabled !== undefined, 'Nothing to change');
export const kycReviewSchema = z.union([approve, z.object({ approve: z.literal(false), reason: ids(KYC_REJECT_REASONS) })]);
export const reportResolveSchema = z.object({ action: z.enum(['DISMISS', 'BAN']), note: text(1000) });
export const banSchema = z.object({ banned: z.boolean(), note: text(1000) });
export const adminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().max(200), password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/),
});
