import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { FILTER_KEYS, PLANS } from '@app/shared';
import type { FilterKey } from '@app/shared';
import type { DiscoverResult, Plan, StandoutsResult } from '@app/shared';
import { ageOn, PrismaService, Tx } from '../common';
import { filtersOf, fullUser, FullUser, ProfilesService } from '../profiles/profiles.service';
import { score, Scorable } from './scoring';

const PAGE = 10;

/** Profile column behind each filter; `languages` is an array, so it matches on any overlap. */
const COLUMNS: Record<FilterKey, string> = {
  intention: 'intention', relationshipType: 'relationship_type', religion: 'religion', languages: 'languages', children: 'children',
  familyPlans: 'family_plans', education: 'education', politics: 'politics', drinking: 'drinking', smoking: 'smoking',
};
/**
 * The dealbreakers in `pref` (a preferences alias) that `prof` (a profiles alias) must meet. Someone
 * who has not answered does not meet a dealbreaker. Aliases and keys are constants, never input.
 */
function dealbreakers(pref: string, prof: string) {
  const isOn = (k: string) => Prisma.raw(`NOT coalesce((${pref}.filters->'${k}'->>'dealbreaker')::boolean, false)`);
  return Prisma.join([
    ...FILTER_KEYS.map((k) => {
      const wanted = Prisma.raw(`ARRAY(SELECT jsonb_array_elements_text(${pref}.filters->'${k}'->'values'))`);
      const col = Prisma.raw(`${prof}.${COLUMNS[k]}`);
      return k === 'languages' ? Prisma.sql`AND (${isOn(k)} OR ${col} && ${wanted})` : Prisma.sql`AND (${isOn(k)} OR ${col} = ANY (${wanted}))`;
    }),
    Prisma.sql`AND (${isOn('height')} OR ${Prisma.raw(`${prof}.height_cm BETWEEN (${pref}.filters->'height'->>'min')::int AND (${pref}.filters->'height'->>'max')::int`)})`,
  ], '\n');
}
const BOTH_WAYS = Prisma.sql`${dealbreakers('mp', 'p')} ${dealbreakers('pp', 'me')}`;

@Injectable()
export class DiscoveryService {
  constructor(private readonly db: PrismaService, private readonly profiles: ProfilesService) {}

  /**
   * The one definition of "may these two be shown to each other". Preferences, age and
   * distance are checked in both directions, and a block in either direction excludes.
   */
  eligible(tx: Tx, viewerId: string, extra: Prisma.Sql) {
    return tx.$queryRaw<{ id: string; km: number }[]>`
      SELECT p.user_id AS id, ST_Distance(p.location, me.location) / 1000 AS km
      FROM profiles me
      JOIN preferences mp ON mp.user_id = me.user_id
      JOIN profiles p ON p.user_id <> me.user_id
      JOIN preferences pp ON pp.user_id = p.user_id
      JOIN users u ON u.id = p.user_id
      WHERE me.user_id = ${viewerId}::uuid
        AND u.status = 'ACTIVE' AND p.discoverable
        AND p.name IS NOT NULL AND p.intention IS NOT NULL AND cardinality(p.languages) > 0
        AND p.gender = ANY (mp.interested_in) AND me.gender = ANY (pp.interested_in)
        AND date_part('year', age(current_date, p.date_of_birth)) BETWEEN GREATEST(mp.min_age, 18) AND mp.max_age
        AND date_part('year', age(current_date, me.date_of_birth)) BETWEEN GREATEST(pp.min_age, 18) AND pp.max_age
        AND ST_DWithin(p.location, me.location, LEAST(mp.max_distance_km, pp.max_distance_km) * 1000)
        ${BOTH_WAYS}
        AND EXISTS (SELECT 1 FROM photos x WHERE x.user_id = p.user_id AND x.status = 'APPROVED')
        AND EXISTS (SELECT 1 FROM prompt_answers x WHERE x.user_id = p.user_id)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = me.user_id AND b.blocked_id = p.user_id)
                                                  OR (b.blocker_id = p.user_id AND b.blocked_id = me.user_id))
        ${extra}`;
  }

  /** People not yet liked, matched or recently passed, ranked by score. */
  private async ranked(userId: string) {
    const me = await this.profiles.requireComplete(userId);
    const rows = await this.eligible(this.db, userId, Prisma.sql`
      AND NOT EXISTS (SELECT 1 FROM likes l WHERE l.from_id = me.user_id AND l.to_id = p.user_id)
      AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.user_a_id = LEAST(me.user_id, p.user_id) AND m.user_b_id = GREATEST(me.user_id, p.user_id))
      AND NOT EXISTS (SELECT 1 FROM passes x WHERE x.from_id = me.user_id AND x.to_id = p.user_id AND x.created_at > now() - interval '30 days')
      ORDER BY u.last_active_at DESC LIMIT 300`);
    const km = new Map(rows.map((r) => [r.id, r.km]));
    const users = await this.db.user.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: fullUser });
    const mine = toScorable(me);
    const now = new Date();
    const ranked = users
      .map((u) => ({ u, s: score(mine, toScorable(u), km.get(u.id)!, me.preferences!.maxDistanceKm) + lift(u, now) }))
      .sort((a, b) => b.s - a.s);
    return { me, ranked };
  }

  async discover(userId: string): Promise<DiscoverResult> {
    const { me, ranked } = await this.ranked(userId);
    // Standouts get their own tab, so they are not repeated in the main feed.
    const standout = new Set(pickStandouts(ranked, PLANS[me.plan].standouts).map((r) => r.u.id));
    return { profiles: ranked.filter((r) => !standout.has(r.u.id)).slice(0, PAGE).map((r) => this.profiles.toPublic(r.u)), likesLeft: await this.likesLeft(this.db, userId, me.plan), notesLeft: await this.notesLeft(this.db, userId, me.plan) };
  }

  /**
   * Today's standouts: the best fits with a full profile (several photos and prompts), verified
   * people first. The daily shuffle in the score changes the set at midnight IST.
   */
  async standouts(userId: string): Promise<StandoutsResult> {
    const { me, ranked } = await this.ranked(userId);
    return { profiles: pickStandouts(ranked, PLANS[me.plan].standouts).map((r) => this.profiles.toPublic(r.u)), refreshesAt: new Date(istDayStart() + 86_400_000).toISOString() };
  }

  /** Remaining likes today (days start at midnight IST); null means unlimited. */
  async likesLeft(tx: Tx, userId: string, plan: Plan) {
    const max = PLANS[plan].likesPerDay;
    if (max === null) return null;
    const dayStart = new Date(istDayStart());
    const used = await tx.like.count({ where: { fromId: userId, countsToLimit: true, createdAt: { gte: dayStart } } });
    return Math.max(0, max - used);
  }

  /** Remaining notes today: likes sent with a comment. Null means unlimited. */
  async notesLeft(tx: Tx, userId: string, plan: Plan) {
    const max = PLANS[plan].notesPerDay;
    if (max === null) return null;
    const used = await tx.like.count({ where: { fromId: userId, comment: { not: null }, createdAt: { gte: new Date(istDayStart()) } } });
    return Math.max(0, max - used);
  }
}

/** A running boost puts someone near the front; higher plans give a small, steady lift. */
function lift(u: FullUser, now: Date) {
  return (u.boostUntil && u.boostUntil > now ? 0.3 : 0) + PLANS[u.plan].rank * 0.02;
}

function pickStandouts<T extends { u: FullUser }>(ranked: T[], count: number) {
  const full = ranked.filter((r) => r.u.photos.filter((p) => p.status === 'APPROVED').length >= 2 && r.u.prompts.length >= 2);
  return [...full.filter((r) => r.u.verifiedAt), ...full.filter((r) => !r.u.verifiedAt)].slice(0, count);
}

const IST = 5.5 * 3600_000;
export const istDayStart = () => Math.floor((Date.now() + IST) / 86_400_000) * 86_400_000 - IST;

export function toScorable(u: FullUser): Scorable {
  const p = u.profile!, pref = u.preferences!;
  return {
    filters: filtersOf(u), about: { ...p, heightCm: p.heightCm },
    userId: u.id, age: ageOn(p.dateOfBirth!), minAge: pref.minAge, maxAge: pref.maxAge,
    interests: p.interests, languages: p.languages, intention: p.intention!, lastActiveAt: u.lastActiveAt,
  };
}
