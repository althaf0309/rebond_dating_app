import { Injectable } from '@nestjs/common';
import type { AdminUser, Prisma } from '@prisma/client';
import { MIN_PAYOUT_INR, PAID_PLANS, SKUS, sparksPerMinute } from '@app/shared';
import type {
  AdminCall, AdminCalls, AdminOrder, AdminOrders, AdminOverview, AdminSettings, AdminSubscriptions, AdminUserRow, AdminUsers,
  planChangeSchema, Sku,
} from '@app/shared';
import type { z } from 'zod';
import { ageOn, fail, lock, PrismaService } from '../common';
import { config } from '../config';
import { MediaStore } from '../profiles/media';
import { PricesService } from '../payments/prices.service';
import { RealtimeGateway } from '../realtime.gateway';
import { requireAdminRole } from './admin-auth';

const DAY = 86400_000, IST = 330 * 60_000, PAGE = 50;
/** Midnight in India, today and on the 1st of this month. */
const istDay = (now = Date.now()) => new Date(Math.floor((now + IST) / DAY) * DAY - IST);
const istMonth = (now = Date.now()) => { const t = new Date(now + IST); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1) - IST); };
const istKey = (d: Date) => new Date(+d + IST).toISOString().slice(0, 10);
/** A paid plan counts only until it ends; the account drops to Free the next time it is used. */
const activePlan = (now = new Date()): Prisma.UserWhereInput => ({ plan: { not: 'FREE' }, OR: [{ planExpiresAt: null }, { planExpiresAt: { gt: now } }] });
const offset = (cursor: unknown) => { const n = Number(cursor); return Number.isInteger(n) && n > 0 ? n : 0; };
const kindOf = (sku: string) => SKUS[sku as Sku]?.kind ?? 'PLAN';

const rowInclude = {
  profile: { select: { name: true, gender: true, dateOfBirth: true } },
  photos: { where: { status: 'APPROVED' as const }, orderBy: { position: 'asc' as const }, take: 1 },
} satisfies Prisma.UserInclude;
type RowUser = Prisma.UserGetPayload<{ include: typeof rowInclude }>;

/** What the dashboard shows about the whole app: people, plans, payments, calls and setup. */
@Injectable()
export class InsightsService {
  constructor(private readonly db: PrismaService, private readonly media: MediaStore, private readonly realtime: RealtimeGateway, private readonly prices: PricesService) {}

  private async rows(users: RowUser[]): Promise<AdminUserRow[]> {
    const ids = users.map((u) => u.id), now = new Date();
    const [spent, kyc] = await Promise.all([
      this.db.order.groupBy({ by: ['userId'], where: { userId: { in: ids }, status: 'PAID' }, _sum: { amountInr: true } }),
      this.db.kycCheck.findMany({ where: { userId: { in: ids } }, orderBy: { createdAt: 'desc' }, select: { userId: true, status: true } }),
    ]);
    const spentBy = new Map(spent.map((s) => [s.userId, (s._sum.amountInr ?? 0) * 100]));
    const kycBy = new Map<string, AdminUserRow['kyc']>();
    for (const k of kyc) if (!kycBy.has(k.userId)) kycBy.set(k.userId, k.status);
    return users.map((u) => ({
      userId: u.id, name: u.profile?.name ?? null, age: u.profile?.dateOfBirth ? ageOn(u.profile.dateOfBirth) : null, gender: u.profile?.gender ?? null,
      phoneHint: u.phone ? `ending ${u.phone.slice(-4)}` : null, photo: u.photos[0] ? this.media.signedUrl(u.photos[0].id) : null,
      status: u.status, plan: u.plan, planActive: u.plan !== 'FREE' && (!u.planExpiresAt || u.planExpiresAt > now), planExpiresAt: u.planExpiresAt?.toISOString() ?? null,
      verified: !!u.verifiedAt, kyc: kycBy.get(u.id) ?? 'NONE', takingCalls: u.talkAvailable, sparks: u.sparks, earningsPaise: u.earningsPaise,
      spentPaise: spentBy.get(u.id) ?? 0, joinedAt: u.createdAt.toISOString(), lastActiveAt: u.lastActiveAt.toISOString(),
    }));
  }

  /** Minutes in calls, from the Sparks they cost (voice and video are priced differently). */
  private async minutes(where: Prisma.CallWhereInput) {
    const [voice, video] = await Promise.all([
      this.db.call.aggregate({ where: { ...where, video: false }, _sum: { sparks: true } }),
      this.db.call.aggregate({ where: { ...where, video: true }, _sum: { sparks: true } }),
    ]);
    return (voice._sum.sparks ?? 0) / sparksPerMinute(false) + (video._sum.sparks ?? 0) / sparksPerMinute(true);
  }

  async overview(admin: AdminUser, queues: AdminOverview['queues']): Promise<AdminOverview> {
    const now = new Date(), live: Prisma.UserWhereInput = { status: 'ACTIVE' };
    const [total, new7d, new30d, activeToday, verified, kyc, takingCalls, paid, banned] = await Promise.all([
      this.db.user.count({ where: { status: { in: ['ACTIVE', 'BANNED'] } } }),
      this.db.user.count({ where: { ...live, createdAt: { gte: new Date(+now - 7 * DAY) } } }),
      this.db.user.count({ where: { ...live, createdAt: { gte: new Date(+now - 30 * DAY) } } }),
      this.db.user.count({ where: { ...live, lastActiveAt: { gte: new Date(+now - DAY) } } }),
      this.db.user.count({ where: { ...live, verifiedAt: { not: null } } }),
      this.db.user.count({ where: { ...live, kycAt: { not: null } } }),
      this.db.user.count({ where: { ...live, talkAvailable: true } }),
      this.db.user.count({ where: { ...live, ...activePlan(now) } }),
      this.db.user.count({ where: { status: 'BANNED' } }),
    ]);
    const users = { total, new7d, new30d, activeToday, verified, kyc, takingCalls, paid, banned };
    if (admin.role === 'MODERATOR') return { users, queues, money: null };

    const from = new Date(+istDay() - 29 * DAY), today = istDay(), month = istMonth();
    const [orders, byPlan, expiring7d, callsToday, minutesToday, toSend] = await Promise.all([
      this.db.order.findMany({ where: { status: 'PAID', paidAt: { gte: from < month ? from : month } }, select: { sku: true, amountInr: true, paidAt: true } }),
      this.db.user.groupBy({ by: ['plan'], where: { ...live, ...activePlan(now) }, _count: true }),
      this.db.user.count({ where: { ...live, plan: { not: 'FREE' }, planExpiresAt: { gt: now, lte: new Date(+now + 7 * DAY) } } }),
      this.db.call.count({ where: { talk: true, valuePaise: { gt: 0 }, createdAt: { gte: today } } }),
      this.minutes({ talk: true, valuePaise: { gt: 0 }, createdAt: { gte: today } }),
      this.db.payout.aggregate({ where: { status: 'REQUESTED' }, _sum: { amountPaise: true, tdsPaise: true }, _count: true }),
    ]);
    const days = Array.from({ length: 30 }, (_, i) => ({ day: istKey(new Date(+from + i * DAY)), plansPaise: 0, otherPaise: 0 }));
    const byDay = new Map(days.map((d) => [d.day, d]));
    let todayPaise = 0, monthPaise = 0, last30Paise = 0;
    for (const o of orders) {
      const paise = o.amountInr * 100, at = o.paidAt!;
      if (at >= today) todayPaise += paise;
      if (at >= month) monthPaise += paise;
      const d = at >= from ? byDay.get(istKey(at)) : undefined;
      if (!d) continue;
      last30Paise += paise;
      if (kindOf(o.sku) === 'PLAN') d.plansPaise += paise; else d.otherPaise += paise;
    }
    const counts = new Map(byPlan.map((p) => [p.plan, p._count]));
    return {
      users, queues,
      money: {
        todayPaise, monthPaise, last30Paise, daily: days, expiring7d, callsToday, callMinutesToday: minutesToday,
        paidByPlan: PAID_PLANS.map((plan) => ({ plan, active: counts.get(plan) ?? 0 })),
        payoutsToSendPaise: (toSend._sum.amountPaise ?? 0) - (toSend._sum.tdsPaise ?? 0), payoutsToSend: toSend._count,
      },
    };
  }

  /** Everyone, newest or most recently active first. Search by name, or by 4 or more digits of the phone number. */
  async users(admin: AdminUser, q: { search?: unknown; filter?: unknown; sort?: unknown; cursor?: unknown }): Promise<AdminUsers> {
    requireAdminRole(admin);
    const search = typeof q.search === 'string' ? q.search.trim().slice(0, 80) : '', digits = search.replace(/\D/g, '');
    const filters: Record<string, Prisma.UserWhereInput> = {
      all: { status: { not: 'DELETED' } }, paid: { status: 'ACTIVE', ...activePlan() }, verified: { status: 'ACTIVE', verifiedAt: { not: null } },
      kyc: { status: 'ACTIVE', kycAt: { not: null } }, calls: { status: 'ACTIVE', talkAvailable: true }, banned: { status: 'BANNED' }, deleted: { status: 'DELETED' },
    };
    const where: Prisma.UserWhereInput = {
      ...(filters[String(q.filter)] ?? filters.all),
      ...(search && (digits.length >= 4 && digits.length === search.replace(/[\s+-]/g, '').length
        ? { phone: { contains: digits } }
        : { profile: { name: { contains: search, mode: 'insensitive' } } })),
    };
    const skip = offset(q.cursor);
    const [users, total] = await Promise.all([
      this.db.user.findMany({ where, include: rowInclude, orderBy: q.sort === 'active' ? { lastActiveAt: 'desc' } : { createdAt: 'desc' }, skip, take: PAGE + 1 }),
      this.db.user.count({ where }),
    ]);
    return { rows: await this.rows(users.slice(0, PAGE)), total, next: users.length > PAGE ? String(skip + PAGE) : null };
  }

  /** Paid plans that are running, soonest to end first, with what each plan brought in over 30 days. */
  async subscriptions(admin: AdminUser, q: { plan?: unknown; view?: unknown }): Promise<AdminSubscriptions> {
    requireAdminRole(admin);
    const now = new Date(), plan = PAID_PLANS.find((p) => p === q.plan);
    const base: Prisma.UserWhereInput = { status: 'ACTIVE', ...activePlan(now) };
    const [byPlan, orders, expiring7d, users] = await Promise.all([
      this.db.user.groupBy({ by: ['plan'], where: base, _count: true }),
      this.db.order.findMany({ where: { status: 'PAID', paidAt: { gte: new Date(+now - 30 * DAY) } }, select: { sku: true, amountInr: true } }),
      this.db.user.count({ where: { status: 'ACTIVE', plan: { not: 'FREE' }, planExpiresAt: { gt: now, lte: new Date(+now + 7 * DAY) } } }),
      this.db.user.findMany({
        where: { ...base, ...(plan && { plan }), ...(q.view === 'expiring' && { planExpiresAt: { gt: now, lte: new Date(+now + 7 * DAY) } }) },
        include: rowInclude, orderBy: [{ planExpiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], take: 200,
      }),
    ]);
    const counts = new Map(byPlan.map((p) => [p.plan, p._count])), income = new Map<string, number>();
    for (const o of orders) {
      const s = SKUS[o.sku as Sku];
      if (s?.kind === 'PLAN') income.set(s.plan, (income.get(s.plan) ?? 0) + o.amountInr * 100);
    }
    return {
      plans: PAID_PLANS.map((p) => ({ plan: p, active: counts.get(p) ?? 0, income30dPaise: income.get(p) ?? 0 })),
      active: [...counts.values()].reduce((a, b) => a + b, 0), expiring7d, rows: await this.rows(users),
    };
  }

  /**
   * Gives a plan for some days (adding to it when they already have that plan) or ends it now.
   * For support and goodwill; nothing is charged, and the note is audited.
   */
  async changePlan(admin: AdminUser, userId: string, b: z.output<typeof planChangeSchema>) {
    requireAdminRole(admin);
    await this.db.$transaction(async (tx) => {
      await lock(tx, `plan:${userId}`);
      const u = await tx.user.findUnique({ where: { id: userId } });
      if (!u || u.status !== 'ACTIVE') throw fail(404, 'NOT_FOUND', 'Only an active account can have its plan changed');
      if (b.action === 'END') {
        await tx.user.update({ where: { id: userId }, data: { plan: 'FREE', planExpiresAt: null } });
        await tx.auditLog.create({ data: { adminId: admin.id, action: 'PLAN_ENDED', targetId: userId, details: { plan: u.plan, note: b.note } } });
        return;
      }
      const now = new Date(), same = u.plan === b.plan && (!u.planExpiresAt || u.planExpiresAt > now);
      if (same && !u.planExpiresAt) throw fail(409, 'PLAN_UNLIMITED', 'They already have this plan with no end date');
      const until = new Date(+(same ? u.planExpiresAt! : now) + b.days * DAY);
      await tx.user.update({ where: { id: userId }, data: { plan: b.plan, planExpiresAt: until } });
      await tx.auditLog.create({ data: { adminId: admin.id, action: 'PLAN_GIVEN', targetId: userId, details: { plan: b.plan, days: b.days, until: until.toISOString(), from: u.plan, note: b.note } } });
    });
    this.realtime.toUser(userId, 'account:updated', {});
  }

  async orders(admin: AdminUser, q: { status?: unknown; kind?: unknown; cursor?: unknown }): Promise<AdminOrders> {
    requireAdminRole(admin);
    const kinds = ['PLAN', 'BOOST', 'BOUQUET', 'SPARKS'] as const, kind = kinds.find((k) => k === q.kind);
    const skus = kind ? Object.entries(SKUS).filter(([, s]) => s.kind === kind).map(([k]) => k) : undefined;
    const status = (['CREATED', 'PAID', 'FAILED'] as const).find((s) => s === q.status);
    const where: Prisma.OrderWhereInput = { ...(status && { status }), ...(skus && { sku: { in: skus } }) };
    const skip = offset(q.cursor);
    const [rows, paid] = await Promise.all([
      this.db.order.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: PAGE + 1 }),
      this.db.order.aggregate({ where: { ...where, status: 'PAID' }, _sum: { amountInr: true }, _count: true }),
    ]);
    const page = rows.slice(0, PAGE);
    const names = new Map((await this.db.profile.findMany({ where: { userId: { in: page.map((o) => o.userId) } }, select: { userId: true, name: true } })).map((p) => [p.userId, p.name]));
    return {
      rows: page.map((o): AdminOrder => ({
        id: o.id, sku: o.sku, kind: kindOf(o.sku), amountPaise: o.amountInr * 100, status: o.status as AdminOrder['status'], provider: o.provider,
        providerOrderId: o.providerOrderId, providerPaymentId: o.providerPaymentId, createdAt: o.createdAt.toISOString(), paidAt: o.paidAt?.toISOString() ?? null,
        person: { userId: o.userId, name: names.get(o.userId) ?? null },
      })),
      next: rows.length > PAGE ? String(skip + PAGE) : null, paidPaise: (paid._sum.amountInr ?? 0) * 100, paidCount: paid._count,
    };
  }

  /** Calling-area calls, and who earned most from answering them. */
  async calls(admin: AdminUser, days: number): Promise<AdminCalls> {
    requireAdminRole(admin);
    const where: Prisma.CallWhereInput = { talk: true, createdAt: { gte: new Date(Date.now() - days * DAY) } };
    const [rows, sums, minutes, earners] = await Promise.all([
      this.db.call.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.db.call.aggregate({ where: { ...where, valuePaise: { gt: 0 } }, _count: true, _sum: { valuePaise: true, earnerPaise: true, profitPaise: true } }),
      this.minutes({ ...where, valuePaise: { gt: 0 } }),
      this.db.call.groupBy({ by: ['calleeId', 'video'], where: { ...where, valuePaise: { gt: 0 } }, _count: true, _sum: { sparks: true, earnerPaise: true } }),
    ]);
    const top = new Map<string, { calls: number; minutes: number; earnedPaise: number }>();
    for (const e of earners) {
      const t = top.get(e.calleeId) ?? { calls: 0, minutes: 0, earnedPaise: 0 };
      t.calls += e._count; t.minutes += (e._sum.sparks ?? 0) / sparksPerMinute(e.video); t.earnedPaise += e._sum.earnerPaise ?? 0;
      top.set(e.calleeId, t);
    }
    const best = [...top.entries()].sort((a, b) => b[1].earnedPaise - a[1].earnedPaise).slice(0, 10);
    const ids = [...new Set([...rows.flatMap((c) => [c.callerId, c.calleeId]), ...best.map(([id]) => id)])];
    const names = new Map((await this.db.profile.findMany({ where: { userId: { in: ids } }, select: { userId: true, name: true } })).map((p) => [p.userId, p.name]));
    const who = (userId: string) => ({ userId, name: names.get(userId) ?? null });
    return {
      days,
      rows: rows.map((c): AdminCall => ({
        id: c.id, caller: who(c.callerId), callee: who(c.calleeId), video: c.video, status: c.status, minutes: c.sparks / sparksPerMinute(c.video),
        sparks: c.sparks, valuePaise: c.valuePaise, earnerPaise: c.earnerPaise, profitPaise: c.profitPaise, createdAt: c.createdAt.toISOString(),
      })),
      totals: { count: sums._count, minutes, valuePaise: sums._sum.valuePaise ?? 0, earnerPaise: sums._sum.earnerPaise ?? 0, profitPaise: sums._sum.profitPaise ?? 0 },
      top: best.map(([userId, t]) => ({ ...who(userId), ...t })),
    };
  }

  async settings(admin: AdminUser): Promise<AdminSettings> {
    requireAdminRole(admin);
    const c = config;
    return {
      environment: c.NODE_ENV, otp: c.OTP_PROVIDER, razorpay: !!(c.RAZORPAY_KEY_ID && c.RAZORPAY_KEY_SECRET), razorpayWebhook: !!c.RAZORPAY_WEBHOOK_SECRET,
      razorpayx: !!c.RAZORPAYX_ACCOUNT_NUMBER, razorpayxWebhook: !!c.RAZORPAYX_WEBHOOK_SECRET, autoPayoutMaxInr: c.AUTO_PAYOUT_MAX_INR,
      cashfree: c.CASHFREE_VERIFY_CLIENT_ID && c.CASHFREE_VERIFY_CLIENT_SECRET ? c.CASHFREE_VERIFY_ENV : 'off', cashfreeSigned: !!c.CASHFREE_VERIFY_PUBLIC_KEY_PATH,
      minPayoutInr: MIN_PAYOUT_INR,
      tds: { section: c.TDS_SECTION, ratePct: c.TDS_RATE_BPS / 100, thresholdInr: c.TDS_THRESHOLD_INR, noPanRatePct: c.TDS_NO_PAN_RATE_BPS / 100 },
      prices: await this.prices.rows(),
    };
  }
}

