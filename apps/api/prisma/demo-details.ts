import { DETAILS, Details } from '@app/shared';

/**
 * More about you for demo person i: most details answered, a few skipped, varied from person to
 * person. Most have never married and grew up near where they live, as most real profiles would.
 */
export function demoDetails(i: number, districtId: string): Details {
  const out: Details = {};
  DETAILS.forEach((d, k) => {
    if ((i + k) % 6 === 5) return;
    const pick = d.options[(i * 3 + k * 7) % d.options.length]!.id;
    out[d.key] = d.key === 'maritalStatus' ? (i % 7 === 3 ? 'DIVORCED' : 'NEVER_MARRIED')
      : d.key === 'hometown' ? (i % 4 === 1 ? pick : districtId)
      : pick;
  });
  return out;
}
