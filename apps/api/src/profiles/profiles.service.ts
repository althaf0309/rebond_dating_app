import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DETAILS, DISTRICTS, LIMITS, PAID_FILTERS, PLANS } from '@app/shared';
import type { About, Details, ProfilePreview, AvatarState, Filters, Me, MissingStep, OwnPhoto, Photo, PreferencesInput, ProfileUpdate, PublicProfile, Settings } from '@app/shared';
import { ageOn, assertPublicText, fail, lock, PrismaService, RateLimiter } from '../common';
import { kycState } from '../kyc/pan';
import { RealtimeGateway } from '../realtime.gateway';
import { MediaStore } from './media';

const IST = 5.5 * 3600_000;

/** Stored details, keeping only keys and options the catalog still has (so a removed one disappears). */
export function detailsOf(stored: Prisma.JsonValue | undefined): Details {
  const s = (stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}) as Record<string, unknown>;
  const out: Details = {};
  for (const d of DETAILS) { const v = s[d.key]; if (typeof v === 'string' && d.options.some((x) => x.id === v)) out[d.key] = v; }
  return out;
}
/** An avatar still drawing after this was lost (the server restarted): it shows as failed, to try again. */
const AVATAR_STALE_MS = 5 * 60_000;
/** Monday 00:00 in India, when the free weekly boosts come back. */
export function istWeekStart(now = Date.now()) {
  const day = Math.floor((now + IST) / 86_400_000) * 86_400_000;
  const monday = (new Date(day).getUTCDay() + 6) % 7;
  return new Date(day - monday * 86_400_000 - IST);
}
/** Free boosts the plan still gives this week. */
export function freeBoostsLeft(u: { plan: keyof typeof PLANS; freeBoostsUsed: number; freeBoostWeek: Date | null }) {
  const used = u.freeBoostWeek && u.freeBoostWeek.getTime() === istWeekStart().getTime() ? u.freeBoostsUsed : 0;
  return Math.max(0, PLANS[u.plan].weeklyBoosts - used);
}

export const fullUser = {
  profile: true, preferences: true, settings: true,
  photos: { orderBy: { position: 'asc' } }, prompts: { orderBy: { position: 'asc' } },
} satisfies Prisma.UserInclude;
export type FullUser = Prisma.UserGetPayload<{ include: typeof fullUser }>;

export const DEFAULT_SETTINGS: Settings = {
  showLastActive: true, readReceipts: true, commentFilter: true, hiddenWords: [], notifyLikes: true, notifyMatches: true, notifyMessages: true,
};
export const settingsOf = (u: { settings: Settings | null }): Settings => {
  if (!u.settings) return DEFAULT_SETTINGS;
  const { showLastActive, readReceipts, commentFilter, hiddenWords, notifyLikes, notifyMatches, notifyMessages } = u.settings;
  return { showLastActive, readReceipts, commentFilter, hiddenWords, notifyLikes, notifyMatches, notifyMessages };
};
export const filtersOf = (u: FullUser) => (u.preferences?.filters ?? {}) as Filters;
/** The same filters with every paid dealbreaker turned into a plain preference. */
export function freeFilters(f: Filters): Filters {
  const out: Record<string, unknown> = { ...f };
  for (const k of PAID_FILTERS) { const x = f[k]; if (x?.dealbreaker) out[k] = { ...x, dealbreaker: false }; }
  return out as Filters;
}

export function missingSteps(u: FullUser): MissingStep[] {
  const p = u.profile, missing: MissingStep[] = [];
  if (!p?.dateOfBirth) missing.push('dateOfBirth');
  if (!p?.name || !p.gender || !p.districtId || !p.intention || !p.languages.length) missing.push('basics');
  if (!u.preferences) missing.push('preferences');
  if (!u.photos.some((p) => p.status !== 'REJECTED')) missing.push('photos');
  if (!u.prompts.length) missing.push('prompts');
  return missing;
}

@Injectable()
export class ProfilesService {
  constructor(
    private readonly db: PrismaService, private readonly media: MediaStore,
    private readonly limiter: RateLimiter, private readonly realtime: RealtimeGateway,
  ) {}

  async load(userId: string) {
    await this.expirePlan(userId);
    return this.db.user.findUniqueOrThrow({ where: { id: userId }, include: fullUser });
  }

  /**
   * Plans run for a fixed term. Once it has passed, the account is Free again and its paid
   * dealbreakers become plain preferences. Checked whenever the account is loaded.
   */
  private async expirePlan(userId: string) {
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { plan: true, planExpiresAt: true } });
    if (!u || u.plan === 'FREE' || !u.planExpiresAt || u.planExpiresAt > new Date()) return;
    await this.db.$transaction(async (tx) => {
      await lock(tx, `plan:${userId}`);
      const n = await tx.user.updateMany({ where: { id: userId, planExpiresAt: { lte: new Date() } }, data: { plan: 'FREE', planExpiresAt: null } });
      const pref = n.count && await tx.preference.findUnique({ where: { userId } });
      if (pref) await tx.preference.update({ where: { userId }, data: { filters: freeFilters(pref.filters as Filters) } });
    });
  }

  async requireComplete(userId: string) {
    const u = await this.load(userId);
    if (missingSteps(u).length) throw fail(403, 'PROFILE_INCOMPLETE', 'Finish your profile first');
    return u;
  }

  private common(u: FullUser) {
    return {
      userId: u.id, bio: u.profile?.bio ?? '',
      languages: (u.profile?.languages ?? []) as PublicProfile['languages'],
      interests: (u.profile?.interests ?? []) as PublicProfile['interests'],
      prompts: u.prompts.map((p) => ({ id: p.id, promptId: p.promptId as PublicProfile['prompts'][0]['promptId'], answer: p.answer })),
      ...this.about(u),
    };
  }

  private about(u: FullUser): About {
    const p = u.profile, consent = !!p?.sensitiveConsentAt;
    return {
      heightCm: p?.heightCm ?? null, work: p?.work ?? null,
      education: (p?.education ?? null) as About['education'], relationshipType: (p?.relationshipType ?? null) as About['relationshipType'],
      children: (p?.children ?? null) as About['children'], familyPlans: (p?.familyPlans ?? null) as About['familyPlans'],
      drinking: (p?.drinking ?? null) as About['drinking'], smoking: (p?.smoking ?? null) as About['smoking'],
      religion: (consent ? p?.religion ?? null : null) as About['religion'], politics: (consent ? p?.politics ?? null : null) as About['politics'],
      details: detailsOf(p?.details),
    };
  }

  /** Every photo with its review state: for the owner and moderators only. */
  ownPhotos(u: FullUser): OwnPhoto[] {
    return u.photos.map((p) => ({ id: p.id, url: this.media.signedUrl(p.id), status: p.status, rejectReason: p.rejectReason as OwnPhoto['rejectReason'] }));
  }

  /** What other people see: only approved photos, and never the date of birth, phone number or a distance. */
  toPublic(u: FullUser): PublicProfile {
    const p = u.profile!;
    return {
      ...this.common(u), verified: !!u.verifiedAt,
      photos: u.photos.filter((x) => x.status === 'APPROVED').map((x) => ({ id: x.id, url: this.media.signedUrl(x.id) })),
      name: p.name!, age: ageOn(p.dateOfBirth!), gender: p.gender!,
      districtId: p.districtId as PublicProfile['districtId'], intention: p.intention as PublicProfile['intention'],
      lastActiveAt: settingsOf(u).showLastActive ? new Date(Math.floor(+u.lastActiveAt / 3600_000) * 3600_000).toISOString() : null,
    };
  }

  /** The Calling-area avatar, the only picture of someone shown there. */
  avatarOf(u: { avatarId: string | null }): Photo | null {
    return u.avatarId ? { id: u.avatarId, url: this.media.signedUrl(u.avatarId) } : null;
  }

  private avatarState(u: FullUser): AvatarState {
    const stale = u.avatarStatus === 'PENDING' && (!u.avatarConsentAt || Date.now() - +u.avatarConsentAt > AVATAR_STALE_MS);
    return { status: stale ? 'FAILED' : u.avatarStatus, photo: this.avatarOf(u) };
  }

  /** What others see of you: the same public profile Discover shows, built the same way. */
  async preview(userId: string): Promise<ProfilePreview> {
    const u = await this.load(userId), p = u.profile;
    if (!p?.name || !p.dateOfBirth || !p.gender) throw fail(403, 'PROFILE_INCOMPLETE', 'Finish your profile first');
    const approved = u.photos.filter((x) => x.status === 'APPROVED').length;
    const hidden: ProfilePreview['hidden'] = [];
    if (missingSteps(u).length) hidden.push('INCOMPLETE');
    if (!approved) hidden.push('NO_APPROVED_PHOTO');
    if (!p.discoverable) hidden.push('NOT_DISCOVERABLE');
    return { profile: this.toPublic(u), hiddenPhotos: u.photos.length - approved, hidden };
  }

  async me(userId: string): Promise<Me> {
    const u = await this.load(userId), p = u.profile, pref = u.preferences;
    const [last, kyc] = await Promise.all([
      this.db.verification.findFirst({ where: { userId, status: { not: 'STARTED' } }, orderBy: { createdAt: 'desc' } }),
      this.db.kycCheck.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      ...this.common(u), phone: u.phone!, plan: u.plan, photos: this.ownPhotos(u), verified: !!u.verifiedAt,
      verification: (u.verifiedAt ? { status: 'APPROVED', rejectReason: null }
        : { status: last?.status ?? 'NONE', rejectReason: last?.rejectReason ?? null }) as Me['verification'],
      name: p?.name ?? null, age: p?.dateOfBirth ? ageOn(p.dateOfBirth) : null, gender: p?.gender ?? null,
      districtId: (p?.districtId ?? null) as Me['districtId'], intention: (p?.intention ?? null) as Me['intention'],
      discoverable: p?.discoverable ?? true,
      preferences: pref && { interestedIn: pref.interestedIn, minAge: pref.minAge, maxAge: pref.maxAge, maxDistanceKm: pref.maxDistanceKm, filters: filtersOf(u) },
      missing: missingSteps(u), settings: settingsOf(u), sensitiveConsent: !!p?.sensitiveConsentAt,
      planExpiresAt: u.planExpiresAt?.toISOString() ?? null, boostUntil: u.boostUntil && u.boostUntil > new Date() ? u.boostUntil.toISOString() : null,
      boosts: u.boosts, bouquets: u.bouquets, freeBoostsLeft: freeBoostsLeft(u), sparks: u.sparks, talkAvailable: u.talkAvailable, earningsPaise: u.earningsPaise, kyc: kycState(kyc), avatar: this.avatarState(u),
      callsFrom: u.callsFrom?.toISOString() ?? null, callsUntil: u.callsUntil && u.callsUntil > new Date() ? u.callsUntil.toISOString() : null,
    };
  }

  /** Set once. An under-18 answer closes the account so the same number cannot retry with another date. */
  async setDateOfBirth(userId: string, date: string) {
    const dateOfBirth = new Date(`${date}T00:00:00Z`);
    const current = await this.load(userId);
    if (current.profile?.dateOfBirth) throw fail(409, 'DOB_LOCKED', 'Your date of birth is already set. Contact support to correct it.');
    if (ageOn(dateOfBirth) < LIMITS.minAge) {
      await this.db.$transaction([
        this.db.user.update({ where: { id: userId }, data: { status: 'UNDERAGE' } }),
        this.db.session.deleteMany({ where: { userId } }),
        this.db.profile.deleteMany({ where: { userId } }),
        this.db.preference.deleteMany({ where: { userId } }),
        this.db.settings.deleteMany({ where: { userId } }),
        this.db.photo.deleteMany({ where: { userId } }),
        this.db.promptAnswer.deleteMany({ where: { userId } }),
      ]);
      await Promise.all(current.photos.map((p) => this.media.remove(p.id)));
      this.realtime.disconnectUser(userId);
      throw fail(403, 'UNDERAGE', 'You must be 18 or older to use this app');
    }
    await this.db.profile.upsert({ where: { userId }, create: { userId, dateOfBirth }, update: { dateOfBirth } });
    return this.me(userId);
  }

  async update(userId: string, input: ProfileUpdate) {
    const { sensitiveConsent, details: changed, ...rest } = input;
    const data: Omit<ProfileUpdate, 'sensitiveConsent' | 'details'> & { details?: Prisma.InputJsonObject } = rest;
    if (data.work !== undefined) data.work = data.work || null;
    assertPublicText(data.name, data.bio, data.work ?? undefined);
    await this.db.$transaction(async (tx) => {
      const current = await tx.profile.findUnique({ where: { userId } });
      const consentAt = current?.sensitiveConsentAt ?? (sensitiveConsent ? new Date() : null);
      if ((data.religion || data.politics) && !consentAt) {
        throw fail(400, 'CONSENT_REQUIRED', 'Agree to share religion or political views before saving them');
      }
      if (consentAt) Object.assign(data, { sensitiveConsentAt: consentAt });
      // Details merge: the ones sent change, null clears one, the rest stay.
      if (changed) {
        const merged: Record<string, string | null> = { ...detailsOf(current?.details), ...changed };
        data.details = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null)) as Prisma.InputJsonObject;
      }
      await tx.profile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      const d = DISTRICTS.find((x) => x.id === data.districtId);
      if (d) await tx.$executeRaw`UPDATE profiles SET location = ST_SetSRID(ST_MakePoint(${d.lng}::float8, ${d.lat}::float8), 4326)::geography WHERE user_id = ${userId}::uuid`;
    });
    return this.me(userId);
  }

  async setPreferences(userId: string, input: PreferencesInput) {
    const { filters, ...data } = input;
    if (filters && PAID_FILTERS.some((k) => filters[k]?.dealbreaker)) {
      const { plan } = await this.load(userId);
      if (!PLANS[plan].paidFilters) throw fail(402, 'PLAN_REQUIRED', 'Dealbreakers on this need a paid plan');
    }
    const withFilters = filters ? { ...data, filters } : data;
    await this.db.preference.upsert({ where: { userId }, create: { userId, ...withFilters }, update: withFilters });
    return this.me(userId);
  }

  async setSettings(userId: string, data: Partial<Settings>) {
    await this.db.settings.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return this.me(userId);
  }

  /** Opens calls from `from` (default now) until `until`, or closes them with null. */
  async setCallTimes(userId: string, from: string | null | undefined, until: string | null) {
    await this.db.user.update({ where: { id: userId }, data: until ? { callsFrom: from ? new Date(from) : new Date(), callsUntil: new Date(until) } : { callsFrom: null, callsUntil: null } });
    return this.me(userId);
  }

  /** Puts the profile at the front of Discover for an hour, using one boost the person has bought. */
  async boost(userId: string) {
    await this.db.$transaction(async (tx) => {
      await lock(tx, `plan:${userId}`);
      const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (u.boostUntil && u.boostUntil > new Date()) throw fail(409, 'BOOST_ACTIVE', 'Your boost is already running');
      const boostUntil = new Date(Date.now() + LIMITS.boostMinutes * 60_000);
      // The plan's free boosts for the week go first, then bought ones.
      if (freeBoostsLeft(u) > 0) {
        const week = istWeekStart(), sameWeek = u.freeBoostWeek?.getTime() === week.getTime();
        await tx.user.update({ where: { id: userId }, data: { boostUntil, freeBoostWeek: week, freeBoostsUsed: sameWeek ? { increment: 1 } : 1 } });
        return;
      }
      if (u.boosts < 1) throw fail(402, 'NO_BOOSTS', 'Get a boost first');
      await tx.user.update({ where: { id: userId }, data: { boosts: { decrement: 1 }, boostUntil } });
    });
    return this.me(userId);
  }

  /** Withdraws consent: religion and political views are erased, not just hidden. */
  async withdrawSensitive(userId: string) {
    await this.db.profile.updateMany({ where: { userId }, data: { religion: null, politics: null, sensitiveConsentAt: null } });
    return this.me(userId);
  }

  /** Everything we hold about the person, for the "Download my data" button (DPDP Act right of access). */
  async export(userId: string) {
    const [me, user, likesSent, likesReceived, passes, blocks, reports, messages] = await Promise.all([
      this.me(userId),
      this.db.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } }),
      this.db.like.findMany({ where: { fromId: userId }, select: { toId: true, targetType: true, comment: true, createdAt: true } }),
      this.db.like.count({ where: { toId: userId } }),
      this.db.pass.findMany({ where: { fromId: userId }, select: { toId: true, createdAt: true } }),
      this.db.block.findMany({ where: { blockerId: userId }, select: { blockedId: true, createdAt: true } }),
      this.db.report.findMany({ where: { reporterId: userId }, select: { reportedId: true, reason: true, details: true, createdAt: true } }),
      this.db.message.findMany({ where: { senderId: userId }, select: { roomId: true, body: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    ]);
    const { photos, ...profile } = me;
    return {
      exportedAt: new Date().toISOString(),
      account: { phone: user.phone, plan: user.plan, createdAt: user.createdAt, lastActiveAt: user.lastActiveAt, dateOfBirth: user.profile?.dateOfBirth ?? null },
      profile, photos: photos.map(({ id, status, rejectReason }) => ({ id, status, rejectReason })),
      likesSent, likesReceivedCount: likesReceived, passes, blocks, reports, messagesSent: messages,
    };
  }

  async setPrompts(userId: string, prompts: { promptId: string; answer: string }[]) {
    assertPublicText(...prompts.map((p) => p.answer));
    await this.db.$transaction([
      this.db.promptAnswer.deleteMany({ where: { userId, promptId: { notIn: prompts.map((p) => p.promptId) } } }),
      // Upsert keeps the id, so likes on an edited prompt still point at it.
      ...prompts.map((p, position) => this.db.promptAnswer.upsert({
        where: { userId_promptId: { userId, promptId: p.promptId } },
        create: { userId, ...p, position }, update: { answer: p.answer, position },
      })),
    ]);
    return this.me(userId);
  }

  async addPhoto(userId: string, file?: Buffer) {
    if (!file) throw fail(400, 'NO_FILE', 'Choose a photo');
    await this.limiter.hit(`photo:${userId}`, 40, 86400);
    const id = randomUUID();
    await this.media.save(id, file);
    try {
      await this.db.$transaction(async (tx) => {
        await lock(tx, `photos:${userId}`);
        const { _count, _max } = await tx.photo.aggregate({ where: { userId }, _count: true, _max: { position: true } });
        if (_count >= LIMITS.maxPhotos) throw fail(409, 'PHOTO_LIMIT', `You can have up to ${LIMITS.maxPhotos} photos`);
        await tx.photo.create({ data: { id, userId, position: (_max.position ?? -1) + 1 } });
      });
    } catch (e) {
      await this.media.remove(id);
      throw e;
    }
    return this.me(userId);
  }

  async removePhoto(userId: string, id: string) {
    await this.db.$transaction(async (tx) => {
      await lock(tx, `photos:${userId}`);
      const photos = await tx.photo.findMany({ where: { userId } });
      if (!photos.some((p) => p.id === id)) throw fail(404, 'NOT_FOUND', 'Photo not found');
      const usable = photos.filter((p) => p.status !== 'REJECTED');
      if (usable.length === 1 && usable[0].id === id) throw fail(409, 'LAST_PHOTO', 'Add another photo before removing this one');
      await tx.photo.delete({ where: { id } });
    });
    await this.media.remove(id);
    return this.me(userId);
  }

  async orderPhotos(userId: string, ids: string[]) {
    await this.db.$transaction(async (tx) => {
      await lock(tx, `photos:${userId}`);
      const mine = await tx.photo.findMany({ where: { userId }, select: { id: true } });
      if (mine.length !== ids.length || !mine.every((p) => ids.includes(p.id))) throw fail(400, 'INVALID_INPUT', 'Send every photo id once');
      for (const [position, id] of ids.entries()) await tx.photo.update({ where: { id }, data: { position } });
    });
    return this.me(userId);
  }
}
