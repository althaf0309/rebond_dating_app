import { Injectable } from '@nestjs/common';
import type { Payout } from '@prisma/client';
import { MIN_PAYOUT_INR } from '@app/shared';
import type { Earnings, PayoutInfo, TalkChat, TalkResult } from '@app/shared';
import { fail, lock, lockPair, PrismaService, RateLimiter, Tx } from '../common';
import { fullUser, ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { PayoutsService } from '../payouts/payouts.service';
import { RoomsService } from '../rooms/rooms.service';
import { tdsFor } from '../tds/tds';

export const payoutInfo = (p: Payout): PayoutInfo => ({
  id: p.id, amountPaise: p.amountPaise, tdsPaise: p.tdsPaise, netPaise: p.amountPaise - p.tdsPaise, upiId: p.upiId, status: p.status, reference: p.reference,
  createdAt: p.createdAt.toISOString(), decidedAt: p.decidedAt?.toISOString() ?? null,
});

/** True when either person has blocked the other. */
export async function blockedEitherWay(tx: Tx, a: string, b: string) {
  return !!(await tx.block.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } }));
}

/** The open Calling-area chat between two people, if there is one. Caller holds the pair lock. */
export async function openTalkRoom(tx: Tx, a: string, b: string) {
  return tx.room.findFirst({ where: { type: 'TALK', closedAt: null, AND: [{ members: { some: { userId: a } } }, { members: { some: { userId: b } } }] } });
}

/** Opens (or reuses) the chat. Starting one needs the other person to be taking calls. */
export async function talkRoomFor(tx: Tx, userId: string, otherId: string) {
  if (userId === otherId) throw fail(400, 'INVALID_INPUT', 'You cannot call yourself');
  if (await blockedEitherWay(tx, userId, otherId)) throw fail(404, 'NOT_AVAILABLE', 'This person is not available');
  const existing = await openTalkRoom(tx, userId, otherId);
  if (existing) return { room: existing, created: false };
  const other = await tx.user.findUnique({ where: { id: otherId } });
  if (other?.status !== 'ACTIVE' || !other.talkAvailable) throw fail(404, 'NOT_AVAILABLE', 'They are not taking calls right now');
  const room = await tx.room.create({ data: { type: 'TALK', members: { create: [{ userId }, { userId: otherId }] } } });
  return { room, created: true };
}

/**
 * The Calling area. It is separate from dating: no match is needed, people opt in to be
 * called, calls cost the caller Sparks (see CallsService), and chats here never appear in the
 * dating Chats list.
 */
@Injectable()
export class TalkService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService, private readonly rooms: RoomsService,
    private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter, private readonly payouts: PayoutsService,
  ) {}

  /* ---------- Earnings from answering paid calls ---------- */

  async earnings(userId: string): Promise<Earnings> {
    const u = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    const [payouts, sums, total, tds] = await Promise.all([
      this.db.payout.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
      this.db.payout.groupBy({ by: ['status'], where: { userId }, _sum: { amountPaise: true } }),
      this.db.call.aggregate({ where: { calleeId: userId, talk: true }, _sum: { earnerPaise: true } }),
      tdsFor(this.db, userId, u.earningsPaise),
    ]);
    const sum = (st: Payout['status']) => sums.find((s) => s.status === st)?._sum.amountPaise ?? 0;
    return {
      availablePaise: u.earningsPaise, requestedPaise: sum('REQUESTED') + sum('SENDING'), paidPaise: sum('PAID'), totalPaise: total._sum.earnerPaise ?? 0,
      minPayoutPaise: MIN_PAYOUT_INR * 100, payouts: payouts.map(payoutInfo), tds: tds.info,
    };
  }

  /**
   * Asks to withdraw everything earned so far. It leaves the balance now, so it can't be asked for
   * twice. TDS is worked out here, under the same lock, and kept back from what is sent. With
   * RazorpayX it may be sent at once (see PayoutsService.afterRequest).
   */
  async requestPayout(userId: string, upiId: string): Promise<Earnings> {
    await this.limiter.hit(`payout:${userId}`, 5, 24 * 3600);
    const id = await this.db.$transaction(async (tx) => {
      await lock(tx, `plan:${userId}`);
      const u = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (u.status !== 'ACTIVE') throw fail(403, 'NOT_ALLOWED', 'This account cannot request payouts');
      if (!u.kycAt) throw fail(403, 'KYC_REQUIRED', 'Verify your identity (KYC) to withdraw');
      if (await tx.payout.findFirst({ where: { userId, status: { in: ['REQUESTED', 'SENDING'] } } })) throw fail(409, 'PAYOUT_OPEN', 'Your last payout request is still being paid');
      if (u.earningsPaise < MIN_PAYOUT_INR * 100) throw fail(400, 'PAYOUT_TOO_SMALL', `You can withdraw once you have ₹${MIN_PAYOUT_INR}`);
      const tds = await tdsFor(tx, userId, u.earningsPaise);
      const p = await tx.payout.create({ data: { userId, amountPaise: u.earningsPaise, tdsPaise: tds.tdsPaise, tdsRateBps: tds.rateBps, tdsYear: tds.year, upiId } });
      await tx.user.update({ where: { id: userId }, data: { earningsPaise: 0 } });
      return p.id;
    });
    await this.payouts.afterRequest(id);
    return this.earnings(userId);
  }

  /**
   * Turning it on needs approved KYC (only people whose PAN was checked can earn from calls) and
   * an avatar, since that is all callers see of them.
   */
  async setAvailable(userId: string, available: boolean) {
    if (available) {
      const u = await this.profiles.requireComplete(userId);
      if (!u.kycAt) throw fail(403, 'KYC_REQUIRED', 'Verify your identity (KYC) to take calls');
      if (!u.avatarId) throw fail(403, 'AVATAR_REQUIRED', 'Make your avatar to take calls');
    }
    await this.db.user.update({ where: { id: userId }, data: { talkAvailable: available } });
    return this.profiles.me(userId);
  }

  async list(userId: string): Promise<TalkResult> {
    await this.profiles.requireComplete(userId);
    const blocks = await this.db.block.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } });
    const hidden = new Set([userId, ...blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId))]);
    const people = await this.db.user.findMany({
      where: { talkAvailable: true, status: 'ACTIVE', id: { notIn: [...hidden] }, avatarId: { not: null }, profile: { name: { not: null } } },
      include: fullUser, orderBy: { lastActiveAt: 'desc' }, take: 50,
    });
    const rooms = await this.db.room.findMany({
      where: { type: 'TALK', closedAt: null, members: { some: { userId } } },
      include: { members: { include: { user: { include: fullUser } } }, messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
    });
    const unread = await this.rooms.unreadCounts(userId);
    const chats = rooms.flatMap((r): TalkChat[] => {
      const other = r.members.find((m) => m.userId !== userId)?.user;
      if (!other || other.status !== 'ACTIVE' || !other.profile?.name) return [];
      return [{
        id: r.id, other: this.rooms.talkPerson(other), createdAt: r.createdAt.toISOString(), unread: unread.get(r.id) ?? 0,
        lastMessage: r.messages[0] ? this.rooms.toMessage(r.messages[0]) : null, otherAvailable: other.talkAvailable,
      }];
    }).sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt));
    return { available: people.map((u) => this.rooms.talkPerson(u)), chats };
  }

  async openChat(userId: string, otherId: string) {
    await this.profiles.requireComplete(userId);
    const { room, created } = await this.db.$transaction(async (tx) => {
      await lockPair(tx, userId, otherId);
      return talkRoomFor(tx, userId, otherId);
    });
    if (created) this.realtime.toUser(otherId, 'talk:updated', {});
    return { id: room.id };
  }
}
