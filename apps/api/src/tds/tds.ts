import type { TdsInfo } from '@app/shared';
import type { Tx } from '../common';
import { config } from '../config';

/** India Standard Time, which decides the financial year and month of a deduction. */
const IST = 330 * 60_000;
const ist = (d: Date) => new Date(+d + IST);

/** The financial year (April to March) a moment falls in, like "2026-27". */
export function financialYear(d = new Date()) {
  const t = ist(d), start = t.getUTCMonth() >= 3 ? t.getUTCFullYear() : t.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
export const isYear = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) && (+s.slice(0, 4) + 1) % 100 === +s.slice(5);

/** Start and end of a quarter of a financial year: Q1 is April to June, Q4 January to March. */
export function quarterRange(year: string, q: 1 | 2 | 3 | 4) {
  const s = +year.slice(0, 4);
  return { from: new Date(Date.UTC(s, 3 + (q - 1) * 3, 1) - IST), to: new Date(Date.UTC(s, 3 + q * 3, 1) - IST) };
}
export const quarterOf = (d = new Date()) => ((Math.floor(((ist(d).getUTCMonth() + 9) % 12) / 3) + 1) as 1 | 2 | 3 | 4);

/** The IST month of a moment, like "2026-04". */
export const monthOf = (d: Date) => ist(d).toISOString().slice(0, 7);

/** TDS deducted in a month is paid to the government by the 7th of the next; March's by 30 April. */
export function dueDate(month: string) {
  const [y, m] = month.split('-').map(Number);
  if (m === 3) return `${y}-04-30`;
  const n = new Date(Date.UTC(y, m, 7));
  return n.toISOString().slice(0, 10);
}

export const ratePct = () => config.TDS_RATE_BPS / 100;

/**
 * Whether the approved PAN has to stay for tax records: they were paid, or a payout is still on its
 * way and will be reported with it. Rejected and failed payouts are not in the TDS report.
 */
export async function panNeeded(tx: Tx, userId: string) {
  return (await tx.payout.count({ where: { userId, status: { in: ['REQUESTED', 'SENDING', 'PAID'] } } })) > 0;
}
/** After a payout was turned down or failed: the PAN of someone who has since deleted their account goes, if no other payout needs it. */
export async function dropUnneededPan(tx: Tx, userId: string) {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { status: true } });
  if (u?.status === 'DELETED' && !(await panNeeded(tx, userId))) await tx.kycCheck.deleteMany({ where: { userId } });
}

/** The automatic PAN check found their approved PAN is not linked to Aadhaar, which makes it inoperative. */
export async function panInoperative(tx: Tx, userId: string) {
  const k = await tx.kycCheck.findFirst({ where: { userId, status: 'APPROVED' }, orderBy: { createdAt: 'desc' }, select: { checkAadhaar: true } });
  return k?.checkAadhaar === 'R';
}

/**
 * The TDS on withdrawing `amount` now. An inoperative PAN counts as no PAN: the higher
 * TDS_NO_PAN_RATE_BPS applies to the whole year, with no threshold. Withdrawals this financial year that were not rejected or
 * failed count towards the threshold. Once the year's total passes it, TDS is due on the whole
 * year at the rate; whatever earlier withdrawals did not already deduct is taken from this one.
 * A rejected or failed payout drops out, so its TDS is never counted.
 */
export async function tdsFor(tx: Tx, userId: string, amount: number, now = new Date()): Promise<{ year: string; tdsPaise: number; rateBps: number; info: TdsInfo }> {
  const year = financialYear(now);
  const [prior, inoperative] = await Promise.all([
    tx.payout.aggregate({ where: { userId, tdsYear: year, status: { in: ['REQUESTED', 'SENDING', 'PAID'] } }, _sum: { amountPaise: true, tdsPaise: true } }),
    panInoperative(tx, userId),
  ]);
  const gross = prior._sum.amountPaise ?? 0, deducted = prior._sum.tdsPaise ?? 0, total = gross + amount;
  const bps = inoperative ? config.TDS_NO_PAN_RATE_BPS : config.TDS_RATE_BPS;
  const applies = inoperative || total > config.TDS_THRESHOLD_INR * 100;
  const due = applies ? Math.round((total * bps) / 10_000) : 0;
  const tdsPaise = Math.min(amount, Math.max(0, due - deducted));
  return {
    year, tdsPaise, rateBps: applies ? bps : 0,
    info: {
      section: config.TDS_SECTION, ratePct: bps / 100, thresholdPaise: config.TDS_THRESHOLD_INR * 100, year,
      yearGrossPaise: gross, yearTdsPaise: deducted, nextTdsPaise: tdsPaise, panInoperative: inoperative,
    },
  };
}
