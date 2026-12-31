import { createHash } from 'node:crypto';
import type { FilterKey, Filters } from '@app/shared';

/** Dating weights from the product blueprint, section 07. They sum to 1. */
export const WEIGHTS = { compatibility: 0.3, location: 0.15, interests: 0.15, intentions: 0.2, language: 0.1, activity: 0.1 } as const;

export interface Scorable {
  userId: string; age: number; minAge: number; maxAge: number;
  interests: string[]; languages: string[]; intention: string; lastActiveAt: Date;
  /** Saved filters; the ones that are not dealbreakers only nudge the order. */
  filters?: Filters;
  about?: Partial<Record<FilterKey, string | string[] | null>> & { heightCm?: number | null };
}

/** Share of the soft (non-dealbreaker) filters in `wants` that `other` meets; 1 when there are none. */
export function filterFit(wants: Filters | undefined, other: Scorable) {
  const a = other.about ?? {};
  const checks = Object.entries(wants ?? {}).flatMap(([k, f]) => {
    if (!f || f.dealbreaker) return [];
    if (k === 'height') { const h = f as NonNullable<Filters['height']>; return [a.heightCm != null && a.heightCm >= h.min && a.heightCm <= h.max]; }
    const values = (f as { values: string[] }).values, mine = a[k as FilterKey] ?? (k === 'languages' ? other.languages : null);
    return [Array.isArray(mine) ? mine.some((x) => values.includes(x)) : mine != null && values.includes(mine)];
  });
  return checks.length ? checks.filter(Boolean).length / checks.length : 1;
}

const overlap = (a: string[], b: string[]) => {
  const union = new Set([...a, ...b]).size;
  return union ? a.filter((x) => b.includes(x)).length / union : 0;
};
/** 1 in the middle of the wanted range, 0.5 at its edges. */
const ageFit = (age: number, min: number, max: number) => {
  const half = (max - min) / 2;
  return half ? 1 - Math.min(1, Math.abs(age - (min + max) / 2) / half) / 2 : 1;
};
const SERIOUS = ['LONG_TERM', 'MARRIAGE'];
const intentionFit = (a: string, b: string) => (a === b ? 1 : SERIOUS.includes(a) === SERIOUS.includes(b) ? 0.7 : 0.3);

/**
 * Every factor is 0-1. "Compatibility" is how well each person fits the other's stated age
 * preference and soft filters; it deliberately ignores popularity. The daily shuffle (up to 0.05) rotates
 * near-equal profiles so the same few people are not always shown first.
 */
export function score(me: Scorable, other: Scorable, distanceKm: number, maxDistanceKm: number, now = new Date()) {
  const idleDays = Math.max(0, (+now - +other.lastActiveAt) / 86_400_000);
  const shuffle = createHash('sha1').update(`${me.userId}${other.userId}${now.toISOString().slice(0, 10)}`).digest()[0] / 255;
  const ages = (ageFit(other.age, me.minAge, me.maxAge) + ageFit(me.age, other.minAge, other.maxAge)) / 2;
  const soft = (filterFit(me.filters, other) + filterFit(other.filters, me)) / 2;
  return WEIGHTS.compatibility * (me.filters || other.filters ? (ages + soft) / 2 : ages)
    + WEIGHTS.location * Math.max(0, 1 - distanceKm / maxDistanceKm)
    + WEIGHTS.interests * overlap(me.interests, other.interests)
    + WEIGHTS.intentions * intentionFit(me.intention, other.intention)
    + WEIGHTS.language * (me.languages.some((l) => other.languages.includes(l)) ? 1 : 0)
    + WEIGHTS.activity * Math.max(0, 1 - idleDays / 14)
    + 0.05 * shuffle;
}
