import { Injectable } from '@nestjs/common';
import type { AdminUser, Call, Prisma, Report } from '@prisma/client';
import { SKUS, sparksPerMinute } from '@app/shared';
import type { Sku } from '@app/shared';
import type {
  AdminCounts, AdminPayout, AdminPayouts, AdminRevenue, AdminTds, AuditEntry, TdsEntry, TdsMonth, KycTask, kycReviewSchema, payoutDecisionSchema, PersonDetail, PersonSummary, PhotoTask, photoReviewSchema, ReportDetail, reportResolveSchema, ReportSummary,
  verificationReviewSchema, VerificationTask,
} from '@app/shared';
import type { z } from 'zod';
import { ageOn, fail, PrismaService, Tx } from '../common';
import { CallsService } from '../calls/calls.service';
import { LikesService } from '../likes/likes.service';
import { MediaStore } from '../profiles/media';
import { fullUser, FullUser, ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { PayoutsService } from '../payouts/payouts.service';
import { GroupsService } from '../rooms/groups.service';
import { payoutInfo } from '../talk/talk.service';
import { config } from '../config';
import { PanVerifier } from '../kyc/cashfree';
import { KycService } from '../kyc/kyc.service';
import { openPan } from '../kyc/pan';
import { dropUnneededPan, dueDate, financialYear, monthOf, quarterRange, ratePct } from '../tds/tds';
import { requireAdminRole } from './admin-auth';

const QUEUE = 30;
/** What a ban closed, to tell the others once it is saved. */
interface BanEffects { rooms: { roomId: string; other: string }[]; calls: Call[]; groups: string[] }
const gone = () => fail(409, 'ALREADY_REVIEWED', 'Someone already handled this');

@Injectable()
export class AdminService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService, private readonly media: MediaStore,
    private readonly likes: LikesService, private readonly realtime: RealtimeGateway, private readonly payoutsX: PayoutsService,
    private readonly kyc: KycService, private readonly panCheck: PanVerifier,
    private readonly calls: CallsService, private readonly groups: GroupsService,
  ) {}

  private audit(tx: Tx, admin: AdminUser, action: string, targetId: string, details: Prisma.InputJsonObject = {}) {
    return tx.auditLog.create({ data: { adminId: admin.id, action, targetId, details } });
  }

  async counts(): Promise<AdminCounts> {
    const [reports, photos, verifications, payouts, kyc] = await Promise.all([
      this.db.report.count({ where: { status: 'OPEN' } }),
      this.db.photo.count({ where: { status: 'PENDING', user: { status: 'ACTIVE' } } }),
      this.db.verification.count({ where: { status: 'PENDING', user: { status: 'ACTIVE' } } }),
      this.db.payout.count({ where: { status: 'REQUESTED' } }),
      this.db.kycCheck.count({ where: { status: 'PENDING', user: { status: 'ACTIVE' } } }),
    ]);
    return { reports, photos, verifications, payouts, kyc };
  }

  private summary(u: FullUser): PersonSummary {
    return {
      userId: u.id, name: u.profile?.name ?? null, age: u.profile?.dateOfBirth ? ageOn(u.profile.dateOfBirth) : null,
      verified: !!u.verifiedAt, photos: this.profiles.ownPhotos(u),
    };
  }

  // Photos

  async photos(): Promise<PhotoTask[]> {
    const rows = await this.db.photo.findMany({
      where: { status: 'PENDING', user: { status: 'ACTIVE' } }, orderBy: { createdAt: 'asc' }, take: QUEUE, include: { user: { include: fullUser } },
    });
    return rows.map((p) => ({ id: p.id, url: this.media.signedUrl(p.id), createdAt: p.createdAt.toISOString(), person: this.summary(p.user) }));
  }

  async reviewPhoto(admin: AdminUser, id: string, r: z.output<typeof photoReviewSchema>) {
    const reason = r.approve ? null : r.reason;
    const userId = await this.db.$transaction(async (tx) => {
      const done = await tx.photo.updateMany({ where: { id, status: 'PENDING' }, data: { status: r.approve ? 'APPROVED' : 'REJECTED', rejectReason: reason } });
      if (!done.count) throw gone();
      const photo = await tx.photo.findUniqueOrThrow({ where: { id } });
      await this.audit(tx, admin, r.approve ? 'PHOTO_APPROVED' : 'PHOTO_REJECTED', photo.userId, { photoId: id, reason });
      return photo.userId;
    });
    this.realtime.toUser(userId, 'account:updated', {});
  }

  // Selfie verification

  async verifications(): Promise<VerificationTask[]> {
    const rows = await this.db.verification.findMany({
      where: { status: 'PENDING', user: { status: 'ACTIVE' } }, orderBy: { createdAt: 'asc' }, take: QUEUE, include: { user: { include: fullUser } },
    });
    return rows.map((v) => ({
      id: v.id, url: this.media.signedUrl(v.id), pose: v.pose as VerificationTask['pose'], createdAt: v.createdAt.toISOString(), person: this.summary(v.user),
    }));
  }

  async reviewVerification(admin: AdminUser, id: string, r: z.output<typeof verificationReviewSchema>) {
    const reason = r.approve ? null : r.reason, now = new Date();
    const userId = await this.db.$transaction(async (tx) => {
      const done = await tx.verification.updateMany({
        where: { id, status: 'PENDING' }, data: { status: r.approve ? 'APPROVED' : 'REJECTED', rejectReason: reason, reviewedAt: now },
      });
      if (!done.count) throw gone();
      const v = await tx.verification.findUniqueOrThrow({ where: { id } });
      if (r.approve) await tx.user.update({ where: { id: v.userId }, data: { verifiedAt: now } });
      await this.audit(tx, admin, r.approve ? 'SELFIE_APPROVED' : 'SELFIE_REJECTED', v.userId, { reason });
      return v.userId;
    });
    await this.media.remove(id); // the selfie has no use after the decision
    this.realtime.toUser(userId, 'account:updated', {});
  }

  // KYC for people who take calls. Administrators only: it shows full PAN numbers, and each view is recorded.

  async kycQueue(admin: AdminUser): Promise<KycTask[]> {
    requireAdminRole(admin);
    const rows = await this.db.kycCheck.findMany({
      where: { status: 'PENDING', user: { status: 'ACTIVE' } }, orderBy: { createdAt: 'asc' }, take: QUEUE, include: { user: { include: fullUser } },
    });
    const same = await this.db.kycCheck.findMany({ where: { panHash: { in: rows.map((r) => r.panHash) } }, select: { panHash: true, userId: true }, distinct: ['panHash', 'userId'] });
    await this.db.auditLog.createMany({ data: rows.map((r) => ({ adminId: admin.id, action: 'KYC_VIEWED', targetId: r.userId, details: { kycId: r.id } })) });
    return rows.map((r) => ({
      id: r.id, url: this.media.signedUrl(r.id), pan: openPan(r.panEnc), name: r.name, dateOfBirth: r.user.profile!.dateOfBirth!.toISOString().slice(0, 10),
      createdAt: r.createdAt.toISOString(), otherAccounts: same.filter((s) => s.panHash === r.panHash && s.userId !== r.userId).length, person: this.summary(r.user),
      check: r.checkedAt && {
        panStatus: r.checkPanStatus, registeredName: r.checkName, nameMatch: r.checkNameMatch, nameScore: r.checkNameScore,
        aadhaar: r.checkAadhaar, checkedAt: r.checkedAt.toISOString(), error: r.checkError,
      },
      canCheck: this.panCheck.enabled(),
    }));
  }

  /** Runs the PAN check again on a waiting attempt, for when Cashfree could not answer before. An invalid PAN is rejected. */
  async recheckKyc(admin: AdminUser, id: string) {
    requireAdminRole(admin);
    const k = await this.db.kycCheck.findUnique({ where: { id } });
    if (!k || k.status !== 'PENDING') throw gone();
    if (!this.panCheck.enabled()) throw fail(409, 'NOT_AVAILABLE', 'Cashfree PAN checks are not set up');
    const result = await this.kyc.check(id);
    await this.audit(this.db, admin, 'KYC_CHECKED', k.userId, { kycId: id, result });
    if (result === 'INVALID') this.realtime.toUser(k.userId, 'account:updated', {});
  }

  async reviewKyc(admin: AdminUser, id: string, r: z.output<typeof kycReviewSchema>) {
    requireAdminRole(admin);
    const reason = r.approve ? null : r.reason, now = new Date();
    const userId = await this.db.$transaction(async (tx) => {
      const done = await tx.kycCheck.updateMany({
        where: { id, status: 'PENDING' }, data: { status: r.approve ? 'APPROVED' : 'REJECTED', rejectReason: reason, reviewedAt: now, adminId: admin.id },
      });
      if (!done.count) throw gone();
      const k = await tx.kycCheck.findUniqueOrThrow({ where: { id } });
      if (r.approve) await tx.user.update({ where: { id: k.userId }, data: { kycAt: now } });
      await this.audit(tx, admin, r.approve ? 'KYC_APPROVED' : 'KYC_REJECTED', k.userId, { reason, panLast4: k.panLast4 });
      return k.userId;
    });
    await this.media.remove(id); // the card photo has no use after the decision
    this.realtime.toUser(userId, 'account:updated', {});
  }

  // Reports

  private async summaries(rows: Report[]): Promise<ReportSummary[]> {
    const ids = [...new Set(rows.map((r) => r.reportedId))];
    const [people, open] = await Promise.all([
      this.db.profile.findMany({ where: { userId: { in: ids } }, select: { userId: true, name: true } }),
      this.db.report.groupBy({ by: ['reportedId'], where: { reportedId: { in: ids }, status: 'OPEN' }, _count: true }),
    ]);
    const names = new Map(people.map((p) => [p.userId, p.name])), counts = new Map(open.map((o) => [o.reportedId, o._count]));
    return rows.map((r) => ({
      id: r.id, reason: r.reason as ReportSummary['reason'], createdAt: r.createdAt.toISOString(), status: r.status, reportedId: r.reportedId,
      // After account deletion the evidence copy is the only name left.
      reportedName: names.get(r.reportedId) ?? (r.evidence as { profile?: { name?: string } }).profile?.name ?? null,
      openAgainst: counts.get(r.reportedId) ?? 0,
    }));
  }

  /** Possible minors first, then oldest first. */
  async reports(): Promise<ReportSummary[]> {
    const page = (where: Prisma.ReportWhereInput) => this.db.report.findMany({ where: { status: 'OPEN', ...where }, orderBy: { createdAt: 'asc' }, take: 50 });
    return this.summaries([...await page({ reason: 'UNDERAGE' }), ...await page({ reason: { not: 'UNDERAGE' } })]);
  }

  /** Shows private messages, so opening a report is itself recorded. */
  async report(admin: AdminUser, id: string): Promise<ReportDetail> {
    const r = await this.db.report.findUnique({ where: { id } });
    if (!r) throw fail(404, 'NOT_FOUND', 'Report not found');
    await this.audit(this.db, admin, 'REPORT_VIEWED', r.reportedId, { reportId: id });
    const [s] = await this.summaries([r]);
    return { ...s, details: r.details, note: r.note, reporterId: r.reporterId, evidence: r.evidence as unknown as ReportDetail['evidence'] };
  }

  async resolveReport(admin: AdminUser, id: string, { action, note }: z.output<typeof reportResolveSchema>) {
    const { userId, ban } = await this.db.$transaction(async (tx) => {
      const resolution = { status: action === 'BAN' ? 'ACTIONED' : 'DISMISSED', resolvedAt: new Date(), resolvedBy: admin.id, note } as const;
      const done = await tx.report.updateMany({ where: { id, status: 'OPEN' }, data: resolution });
      if (!done.count) throw gone();
      const { reportedId: userId } = await tx.report.findUniqueOrThrow({ where: { id } });
      if (action === 'DISMISS') {
        await this.audit(tx, admin, 'REPORT_DISMISSED', userId, { reportId: id, note });
        return { userId, ban: null };
      }
      // A ban settles every open report about this person.
      await tx.report.updateMany({ where: { reportedId: userId, status: 'OPEN' }, data: resolution });
      return { userId, ban: await this.ban(tx, admin, userId, note, id) };
    });
    if (ban) await this.announceBan(userId, ban);
  }

  // People

  private async ban(tx: Tx, admin: AdminUser, userId: string, note: string, reportId?: string): Promise<BanEffects> {
    const calls = await this.calls.endOpen(tx, userId); // first: it takes the callers' locks
    // Leaves deleted and underage accounts as they are.
    await tx.user.updateMany({ where: { id: userId, status: 'ACTIVE' }, data: { status: 'BANNED' } });
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    const rooms = await this.likes.endAllMatches(tx, userId), groups = await this.groups.leaveAll(tx, userId);
    await this.audit(tx, admin, 'USER_BANNED', userId, { note, ...(reportId && { reportId }) });
    return { rooms, calls, groups };
  }
  private async announceBan(userId: string, { rooms, calls, groups }: BanEffects) {
    this.calls.announceEnded(calls);
    for (const r of rooms) this.realtime.toUser(r.other, 'match:ended', { roomId: r.roomId });
    await this.groups.announceLeft(groups, userId);
    this.realtime.disconnectUser(userId);
  }

  async setBanned(admin: AdminUser, userId: string, banned: boolean, note: string) {
    if (!banned) requireAdminRole(admin);
    const ban = await this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (user?.status !== (banned ? 'ACTIVE' : 'BANNED')) throw gone();
      if (banned) return this.ban(tx, admin, userId, note);
      await tx.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } });
      await this.audit(tx, admin, 'BAN_LIFTED', userId, { note });
      return null;
    });
    if (ban) await this.announceBan(userId, ban);
  }

  async person(admin: AdminUser, userId: string): Promise<PersonDetail> {
    const u = await this.db.user.findUnique({ where: { id: userId }, include: fullUser });
    if (!u) throw fail(404, 'NOT_FOUND', 'Person not found');
    await this.audit(this.db, admin, 'PROFILE_VIEWED', userId);
    const reports = await this.db.report.findMany({ where: { reportedId: userId }, orderBy: { createdAt: 'desc' }, take: 50 });
    let account: PersonDetail['account'] = null;
    if (admin.role !== 'MODERATOR') {
      const [orders, spent, kyc] = await Promise.all([
        this.db.order.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 10 }),
        this.db.order.aggregate({ where: { userId, status: 'PAID' }, _sum: { amountInr: true } }),
        this.db.kycCheck.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { status: true } }),
      ]);
      account = {
        plan: u.plan, planActive: u.plan !== 'FREE' && (!u.planExpiresAt || u.planExpiresAt > new Date()), planExpiresAt: u.planExpiresAt?.toISOString() ?? null,
        kyc: kyc?.status ?? 'NONE', takingCalls: u.talkAvailable, sparks: u.sparks, earningsPaise: u.earningsPaise, spentPaise: (spent._sum.amountInr ?? 0) * 100,
        orders: orders.map((o) => ({
          id: o.id, sku: o.sku, kind: SKUS[o.sku as Sku]?.kind ?? 'PLAN', amountPaise: o.amountInr * 100, status: o.status as 'CREATED' | 'PAID' | 'FAILED', provider: o.provider,
          providerOrderId: o.providerOrderId, providerPaymentId: o.providerPaymentId, createdAt: o.createdAt.toISOString(), paidAt: o.paidAt?.toISOString() ?? null,
          person: { userId, name: u.profile?.name ?? null },
        })),
      };
    }
    return {
      account,
      ...this.summary(u), status: u.status, phoneHint: u.phone && `ending ${u.phone.slice(-4)}`, createdAt: u.createdAt.toISOString(), bio: u.profile?.bio ?? '',
      prompts: u.prompts.map((p) => ({ id: p.id, promptId: p.promptId as PersonDetail['prompts'][0]['promptId'], answer: p.answer })),
      reports: await this.summaries(reports), history: await this.entries({ targetId: userId, action: { notIn: ['PROFILE_VIEWED', 'REPORT_VIEWED'] } }),
    };
  }

  async findByPhone(admin: AdminUser, phone: string) {
    requireAdminRole(admin);
    const u = await this.db.user.findUnique({ where: { phone } });
    if (!u) throw fail(404, 'NOT_FOUND', 'No account uses this number');
    await this.audit(this.db, admin, 'PHONE_LOOKUP', u.id);
    return { userId: u.id };
  }

  private async entries(where: Prisma.AuditLogWhereInput): Promise<AuditEntry[]> {
    const [rows, admins] = await Promise.all([
      this.db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }), this.db.adminUser.findMany({ select: { id: true, name: true } }),
    ]);
    const names = new Map(admins.map((a) => [a.id, a.name]));
    return rows.map((e) => ({
      id: e.id, admin: names.get(e.adminId) ?? 'Removed', action: e.action, targetId: e.targetId, details: e.details as AuditEntry['details'], createdAt: e.createdAt.toISOString(),
    }));
  }
  auditLog(admin: AdminUser) { requireAdminRole(admin); return this.entries({}); }

  /* ---------- Money: payouts and revenue (administrators only) ---------- */

  async payouts(admin: AdminUser, status: 'REQUESTED' | 'SENDING' | 'DONE'): Promise<AdminPayouts> {
    requireAdminRole(admin);
    const rows = await this.db.payout.findMany({
      where: status === 'DONE' ? { status: { in: ['PAID', 'REJECTED', 'FAILED'] } } : { status },
      orderBy: { createdAt: status === 'DONE' ? 'desc' : 'asc' }, take: 100,
    });
    const [users, admins] = await Promise.all([
      this.db.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, include: fullUser }),
      this.db.adminUser.findMany({ select: { id: true, name: true } }),
    ]);
    const byId = new Map(users.map((u) => [u.id, u])), names = new Map(admins.map((a) => [a.id, a.name]));
    const payouts = rows.flatMap((r): AdminPayout[] => {
      const u = byId.get(r.userId);
      return u ? [{ ...payoutInfo(r), person: this.summary(u), adminName: r.adminId ? names.get(r.adminId) ?? 'Removed' : null, providerStatus: r.providerStatus, providerPayoutId: r.providerPayoutId }] : [];
    });
    return { razorpayx: this.payoutsX.enabled(), autoMaxInr: this.payoutsX.enabled() ? config.AUTO_PAYOUT_MAX_INR : 0, payouts };
  }

  /**
   * SEND: RazorpayX pays it. PAID: you sent the money by hand; the reference is the UPI
   * transaction id. REJECT: the amount goes back to their earnings. All are audited.
   */
  async decidePayout(admin: AdminUser, id: string, d: z.output<typeof payoutDecisionSchema>) {
    requireAdminRole(admin);
    const p = await this.db.payout.findUnique({ where: { id } });
    if (!p) throw fail(404, 'NOT_FOUND', 'Payout not found');
    if (d.action === 'SEND') {
      await this.payoutsX.send(id, admin.id);
      await this.audit(this.db, admin, 'PAYOUT_SENT', p.userId, { payoutId: id, amountPaise: p.amountPaise, tdsPaise: p.tdsPaise, upiId: p.upiId });
      return;
    }
    const paid = d.action === 'PAID';
    await this.db.$transaction(async (tx) => {
      const n = await tx.payout.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: paid ? 'PAID' : 'REJECTED', reference: d.reference, adminId: admin.id, decidedAt: new Date() } });
      if (!n.count) throw gone();
      if (!paid) {
        await tx.user.update({ where: { id: p.userId }, data: { earningsPaise: { increment: p.amountPaise } } });
        await dropUnneededPan(tx, p.userId);
      }
      await this.audit(tx, admin, paid ? 'PAYOUT_PAID' : 'PAYOUT_REJECTED', p.userId, { payoutId: id, amountPaise: p.amountPaise, tdsPaise: p.tdsPaise, reference: d.reference });
    });
    this.realtime.toUser(p.userId, 'account:updated', {});
  }

  async revenue(admin: AdminUser, days: number): Promise<AdminRevenue> {
    requireAdminRole(admin);
    const to = new Date(), from = new Date(to.getTime() - days * 86400_000);
    const [orders, calls, voice, video, requested, paid, unspent, held, sending] = await Promise.all([
      this.db.order.groupBy({ by: ['sku'], where: { status: 'PAID', paidAt: { gte: from, lte: to } }, _sum: { amountInr: true }, _count: true }),
      this.db.call.aggregate({ where: { talk: true, valuePaise: { gt: 0 }, createdAt: { gte: from, lte: to } }, _count: true,
        _sum: { valuePaise: true, earnerPaise: true, platformPaise: true, runningPaise: true, profitPaise: true } }),
      this.db.call.aggregate({ where: { talk: true, video: false, valuePaise: { gt: 0 }, createdAt: { gte: from, lte: to } }, _sum: { sparks: true } }),
      this.db.call.aggregate({ where: { talk: true, video: true, valuePaise: { gt: 0 }, createdAt: { gte: from, lte: to } }, _sum: { sparks: true } }),
      this.db.payout.aggregate({ where: { status: 'REQUESTED' }, _sum: { amountPaise: true, tdsPaise: true }, _count: true }),
      this.db.payout.aggregate({ where: { status: 'PAID', decidedAt: { gte: from, lte: to } }, _sum: { amountPaise: true, tdsPaise: true } }),
      this.db.user.aggregate({ _sum: { sparks: true, sparkPaise: true } }),
      this.db.user.aggregate({ _sum: { earningsPaise: true } }),
      this.db.payout.aggregate({ where: { status: 'SENDING' }, _sum: { amountPaise: true, tdsPaise: true } }),
    ]);
    const net = (a: { _sum: { amountPaise: number | null; tdsPaise: number | null } }) => (a._sum.amountPaise ?? 0) - (a._sum.tdsPaise ?? 0);
    const sales = { plansPaise: 0, boostsPaise: 0, bouquetsPaise: 0, sparksPaise: 0, orders: 0 };
    for (const o of orders) {
      const kind = SKUS[o.sku as Sku]?.kind, paise = (o._sum.amountInr ?? 0) * 100;
      sales.orders += o._count;
      if (kind === 'PLAN') sales.plansPaise += paise; else if (kind === 'BOOST') sales.boostsPaise += paise;
      else if (kind === 'BOUQUET') sales.bouquetsPaise += paise; else if (kind === 'SPARKS') sales.sparksPaise += paise;
    }
    const voiceMinutes = (voice._sum.sparks ?? 0) / sparksPerMinute(false), videoMinutes = (video._sum.sparks ?? 0) / sparksPerMinute(true);
    const s = calls._sum;
    return {
      from: from.toISOString(), to: to.toISOString(), sales,
      calls: {
        count: calls._count, minutes: voiceMinutes + videoMinutes, voiceMinutes, videoMinutes,
        valuePaise: s.valuePaise ?? 0, earnerPaise: s.earnerPaise ?? 0, platformPaise: s.platformPaise ?? 0, runningPaise: s.runningPaise ?? 0, profitPaise: s.profitPaise ?? 0,
      },
      // To send and being sent are after TDS; paid is what left earnings, TDS included.
      payouts: {
        requestedPaise: net(requested), sendingPaise: net(sending), requestedCount: requested._count,
        paidPaise: paid._sum.amountPaise ?? 0, paidTdsPaise: paid._sum.tdsPaise ?? 0,
      },
      unspent: { sparks: unspent._sum.sparks ?? 0, valuePaise: unspent._sum.sparkPaise ?? 0 },
      earningsHeldPaise: held._sum.earningsPaise ?? 0,
    };
  }

  /**
   * TDS for one quarter, for the quarterly return (Form 26Q) and the monthly deposits. Every
   * withdrawal that was not rejected or failed is listed, with or without TDS, so the CA sees
   * the amounts below the threshold too. It shows full PANs, so each person shown is audited.
   */
  async tds(admin: AdminUser, year: string, quarter: 1 | 2 | 3 | 4): Promise<AdminTds> {
    requireAdminRole(admin);
    const { from, to } = quarterRange(year, quarter);
    const rows = await this.db.payout.findMany({
      where: { tdsYear: year, createdAt: { gte: from, lt: to }, status: { in: ['REQUESTED', 'SENDING', 'PAID'] } }, orderBy: { createdAt: 'asc' },
    });
    const ids = [...new Set(rows.map((r) => r.userId))];
    const [cards, years] = await Promise.all([
      this.db.kycCheck.findMany({ where: { userId: { in: ids }, status: 'APPROVED' }, orderBy: { createdAt: 'desc' } }),
      this.db.payout.findMany({ distinct: ['tdsYear'], select: { tdsYear: true } }),
    ]);
    const card = new Map<string, (typeof cards)[number]>();
    for (const k of cards) if (!card.has(k.userId)) card.set(k.userId, k);
    if (ids.length) await this.db.auditLog.createMany({ data: ids.map((targetId) => ({ adminId: admin.id, action: 'TDS_VIEWED', targetId, details: { year, quarter } })) });

    const entries = rows.map((r): TdsEntry => {
      const k = card.get(r.userId);
      return {
        payoutId: r.id, userId: r.userId, name: k ? k.checkName ?? k.name : null, pan: k ? openPan(k.panEnc) : null, date: r.createdAt.toISOString(),
        grossPaise: r.amountPaise, tdsPaise: r.tdsPaise, status: r.status, ratePct: r.tdsRateBps / 100, panInoperative: k?.checkAadhaar === 'R',
      };
    });
    const start = +year.slice(0, 4);
    const months = [0, 1, 2].map((i): TdsMonth => {
      const month = new Date(Date.UTC(start, 3 + (quarter - 1) * 3 + i, 1)).toISOString().slice(0, 7);
      const inMonth = rows.filter((r) => monthOf(r.createdAt) === month);
      return { month, grossPaise: inMonth.reduce((n, r) => n + r.amountPaise, 0), tdsPaise: inMonth.reduce((n, r) => n + r.tdsPaise, 0), dueDate: dueDate(month) };
    });
    return {
      year, quarter, section: config.TDS_SECTION, ratePct: ratePct(), thresholdPaise: config.TDS_THRESHOLD_INR * 100,
      years: [...new Set([financialYear(), ...years.map((y) => y.tdsYear)])].sort().reverse(),
      months, entries,
      totals: { grossPaise: entries.reduce((n, e) => n + e.grossPaise, 0), tdsPaise: entries.reduce((n, e) => n + e.tdsPaise, 0), people: ids.length },
    };
  }
}
