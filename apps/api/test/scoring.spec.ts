import { score, Scorable, WEIGHTS } from '../src/discovery/scoring';
import { ageOn } from '../src/common';

const now = new Date('2026-06-15T10:00:00Z');
const base: Scorable = { userId: 'a', age: 28, minAge: 24, maxAge: 32, interests: ['music', 'food'], languages: ['ml'], intention: 'LONG_TERM', lastActiveAt: now };
const other = (o: Partial<Scorable> = {}) => ({ ...base, userId: 'b', ...o });
const s = (o: Partial<Scorable> = {}, km = 0) => score(base, other(o), km, 100, now);

test('weights sum to 1 and an ideal profile scores 1 before the shuffle', () => {
  expect(Object.values(WEIGHTS).reduce((a: number, b) => a + b, 0)).toBeCloseTo(1);
  expect(s()).toBeGreaterThanOrEqual(1 - 1e-9);
  expect(s()).toBeLessThanOrEqual(1.05 + 1e-9);
});
test('each factor lowers the score', () => {
  expect(s({ age: 32 })).toBeLessThan(s());
  expect(s({}, 90)).toBeLessThan(s());
  expect(s({ interests: [] })).toBeLessThan(s());
  expect(s({ intention: 'STILL_DECIDING' })).toBeLessThan(s());
  expect(s({ languages: ['hi'] })).toBeLessThan(s());
  expect(s({ lastActiveAt: new Date('2026-05-01') })).toBeLessThan(s());
});
test('turns 18 on the birthday, not the day before', () => {
  expect(ageOn(new Date('2008-06-15'), now)).toBe(18);
  expect(ageOn(new Date('2008-06-16'), now)).toBe(17);
});
