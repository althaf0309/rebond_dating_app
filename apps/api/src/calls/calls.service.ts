import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Call } from '@prisma/client';
import { LIMITS, sparksPerMinute, splitPaise } from '@app/shared';
import type { CallInfo } from '@app/shared';
import { fail, lock, lockPair, orderedPair, PrismaService, RateLimiter, Tx } from '../common';
import { config } from '../config';
import { fullUser, ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { RoomsService } from '../rooms/rooms.service';
import { talkRoomFor } from '../talk/talk.service';

const MINUTE = 60_000;
/** The apps report every LIMITS.callAliveSeconds; a paid call neither has reported for this long is over. */
const LOST_MS = LIMITS.callAliveSeconds * 3 * 1000 + 15_000;
const SWEEP_MS = 30_000;
/** After a restart, how long the apps get to report again before a call counts as lost. */
const FIRST_SWEEP_MS = MINUTE;

/**
 * One-to-one voice and video calls, of two kinds:
 * - Dating: free, only between people who are matched.
 * - Calling area (`talk`): to someone who switched on calls, no match needed. The caller pays
 *   sparksPerMinute(video) for each minute as it starts: the first when the call is answered,
 *   then one a minute. The rupee value of those Sparks is shared by REVENUE_SPLIT, and the
 *   answerer's part goes to their earnings at once. The call ends when the next minute can't be paid,
 *   or when neither app has said it is still connected. Timers do the charging; `sweep` takes over
 *   from the database when they are gone (after a restart).
 * Media goes peer to peer over WebRTC; the server only rings, relays the connection set-up (see
 * RealtimeGateway), meters paid calls and keeps the call history.
 */
@Injectable()
export class CallsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Calls');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private sweeper?: NodeJS.Timeout;
  constructor(
    private readonly db: PrismaService, private readonly rooms: RoomsService, private readonly realtime: RealtimeGateway,
    private readonly limiter: RateLimiter, private readonly profiles: ProfilesService,
  ) {}

  onModuleInit() {
    // Tests call sweep() themselves.
    if (config.NODE_ENV === 'test') return;
    const run = () => {
      void this.sweep().catch((e: Error) => this.log.error(`Sweep failed: ${e.message}`)).finally(() => { if (this.sweeper) this.sweeper = setTimeout(run, SWEEP_MS); });
    };
    this.sweeper = setTimeout(run, FIRST_SWEEP_MS);
  }
  onModuleDestroy() {
    clearTimeout(this.sweeper); this.sweeper = undefined;
    for (const t of this.timers.values()) clearTimeout(t);
  }

  /**
   * Finishes what lost timers left behind: rings nobody answered, and paid calls whose next minute
   * is overdue. Time that passed while the server was down is not charged.
   */
  async sweep() {
    const late = new Date(Date.now() - 5000); // a live timer is never this late
    const [ringing, overdue] = await Promise.all([
      this.db.call.findMany({ where: { endedAt: null, status: 'RINGING', createdAt: { lt: new Date(+late - LIMITS.ringSeconds * 1000) } }, select: { id: true }, take: 100 }),
      this.db.call.findMany({ where: { endedAt: null, status: 'ANSWERED', talk: true, OR: [{ paidUntil: { lt: late } }, { paidUntil: null, answeredAt: { lt: late } }] }, select: { id: true }, take: 100 }),
    ]);
    for (const c of ringing) await this.finish(c.id, 'MISSED', true);
    for (const c of overdue) await this.nextMinute(c.id);
  }

  iceServers() { return { iceServers: config.ICE_SERVERS.split(',').map((u) => u.trim()).filter(Boolean).map((urls) => ({ urls })) }; }

  private toInfo(c: Call, viewerId: string, other: Parameters<RoomsService['person']>[0]): CallInfo {
    return {
      id: c.id, video: c.video, status: c.status, outgoing: c.callerId === viewerId, other: c.talk ? this.rooms.talkPerson(other) : this.rooms.person(other),
      createdAt: c.createdAt.toISOString(), answeredAt: c.answeredAt?.toISOString() ?? null, endedAt: c.endedAt?.toISOString() ?? null,
      talk: c.talk, sparks: c.sparks, earnedPaise: c.calleeId === viewerId ? c.earnerPaise : 0,
    };
  }

  private async info(c: Call, viewerId: string): Promise<CallInfo> {
    const other = await this.db.user.findUniqueOrThrow({ where: { id: c.callerId === viewerId ? c.calleeId : c.callerId }, include: fullUser });
    return this.toInfo(c, viewerId, other);
  }

  async start(userId: string, otherId: string, video: boolean, talk = false): Promise<CallInfo> {
    await this.limiter.hit(`call:${userId}`, 20, 3600);
    if (talk) await this.profiles.requireComplete(userId);
    const [userAId, userBId] = orderedPair(userId, otherId);
    let newChat = false;
    const call = await this.db.$transaction(async (tx) => {
      await lockPair(tx, userId, otherId);
      let roomId: string;
      if (talk) {
        // Calls need the other person to be taking calls now, even in a chat you already have.
        const other = await tx.user.findUnique({ where: { id: otherId } });
        if (other?.status !== 'ACTIVE' || !other.talkAvailable) throw fail(404, 'NOT_AVAILABLE', 'They are not taking calls right now');
        const me = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        if (me.sparks < sparksPerMinute(video)) throw fail(402, 'NO_SPARKS', 'Get Sparks to make a call');
        const { room, created } = await talkRoomFor(tx, userId, otherId);
        roomId = room.id; newChat = created;
      } else {
        const match = await tx.match.findFirst({ where: { userAId, userBId, endedAt: null }, include: { room: true } });
        if (!match || match.room.closedAt) throw fail(403, 'NOT_MATCHED', 'You can only call people you have matched with');
        const other = await tx.user.findUnique({ where: { id: otherId } });
        if (other?.status !== 'ACTIVE') throw fail(404, 'NOT_AVAILABLE', 'This person is not available');
        roomId = match.roomId;
      }
      const recent = new Date(Date.now() - 2 * 3600_000);
      const busy = await tx.call.findFirst({ where: { endedAt: null, createdAt: { gte: recent }, OR: [{ callerId: { in: [userId, otherId] } }, { calleeId: { in: [userId, otherId] } }] } });
      if (busy) throw fail(409, 'BUSY', 'One of you is already on a call');
      return tx.call.create({ data: { roomId, callerId: userId, calleeId: otherId, video, talk } });
    });
    if (newChat) this.realtime.toUser(otherId, 'talk:updated', {});
    this.realtime.toUser(otherId, 'call:incoming', { call: await this.info(call, otherId) });
    this.timers.set(call.id, setTimeout(() => void this.finish(call.id, 'MISSED', true), LIMITS.ringSeconds * 1000));
    return this.info(call, userId);
  }

  private async mine(callId: string, userId: string) {
    const c = await this.db.call.findFirst({ where: { id: callId, OR: [{ callerId: userId }, { calleeId: userId }] } });
    if (!c) throw fail(404, 'NOT_FOUND', 'Call not found');
    return c;
  }

  async answer(userId: string, callId: string) {
    const c = await this.mine(callId, userId);
    if (c.calleeId !== userId) throw fail(403, 'NOT_ALLOWED', 'Only the person being called can answer');
    const n = await this.db.call.updateMany({ where: { id: callId, status: 'RINGING', endedAt: null }, data: { status: 'ANSWERED', answeredAt: new Date() } });
    if (!n.count) throw fail(409, 'CALL_ENDED', 'This call has ended');
    clearTimeout(this.timers.get(callId)); this.timers.delete(callId);
    for (const id of [c.callerId, c.calleeId]) this.realtime.toUser(id, 'call:answered', { callId });
    // Paid from the moment it is answered.
    if (c.talk) await this.chargeMinute(callId);
  }

  /** Either app, every LIMITS.callAliveSeconds while the two are connected. Refused once the call is over, so an app that missed the end closes its screen. */
  async alive(userId: string, callId: string) {
    const n = await this.db.call.updateMany({ where: { id: callId, status: 'ANSWERED', endedAt: null, OR: [{ callerId: userId }, { calleeId: userId }] }, data: { aliveAt: new Date() } });
    if (n.count) return;
    await this.mine(callId, userId);
    throw fail(409, 'CALL_ENDED', 'This call has ended');
  }

  /** The paid time has run out: charges the next minute, or ends a call that neither app says is connected. */
  async nextMinute(callId: string): Promise<boolean> {
    const c = await this.db.call.findUnique({ where: { id: callId } });
    if (!c || c.endedAt) return false;
    if (!c.aliveAt || +c.aliveAt < Date.now() - LOST_MS) {
      await this.finish(callId, 'MISSED', true, undefined, c.aliveAt ?? c.answeredAt ?? undefined);
      return false;
    }
    return this.chargeMinute(callId, true);
  }

  /**
   * Charges the minute that is starting and books the next one. Returns false when the call is
   * over: already ended, or the caller can't pay this minute (then it ends with NO_SPARKS).
   * Runs under the caller's lock, so it never overlaps a purchase or the end of the call. With
   * `ifDue` it leaves a minute that is already paid alone, so two processes never both charge it.
   */
  async chargeMinute(callId: string, ifDue = false): Promise<boolean> {
    clearTimeout(this.timers.get(callId)); this.timers.delete(callId);
    const r = await this.db.$transaction(async (tx) => {
      const c = await tx.call.findUnique({ where: { id: callId } });
      if (!c?.talk || c.status !== 'ANSWERED' || c.endedAt) return null;
      await lock(tx, `plan:${c.callerId}`);
      const now = await tx.call.findUniqueOrThrow({ where: { id: callId } });
      if (now.endedAt || (ifDue && now.paidUntil && +now.paidUntil > Date.now())) return null;
      const rate = sparksPerMinute(now.video), caller = await tx.user.findUniqueOrThrow({ where: { id: c.callerId } });
      if (caller.sparks < rate) return { c, paid: false };
      // Average cost: these Sparks are worth their share of what the caller paid for the balance.
      const value = caller.sparks === rate ? caller.sparkPaise : Math.floor((caller.sparkPaise * rate) / caller.sparks);
      const s = splitPaise(value);
      await tx.user.update({ where: { id: c.callerId }, data: { sparks: { decrement: rate }, sparkPaise: { decrement: value } } });
      await tx.user.update({ where: { id: c.calleeId }, data: { earningsPaise: { increment: s.earner } } });
      await tx.call.update({ where: { id: callId }, data: {
        paidUntil: new Date(Date.now() + MINUTE), sparks: { increment: rate }, valuePaise: { increment: value }, earnerPaise: { increment: s.earner },
        platformPaise: { increment: s.platform }, runningPaise: { increment: s.running }, profitPaise: { increment: s.profit },
      } });
      return { c, paid: true };
    });
    if (!r) return false;
    if (!r.paid) { await this.finish(callId, 'MISSED', true, 'NO_SPARKS'); return false; }
    for (const id of [r.c.callerId, r.c.calleeId]) this.realtime.toUser(id, 'account:updated', {});
    this.timers.set(callId, setTimeout(() => void this.nextMinute(callId).catch((e: Error) => this.log.error(`Call ${callId} not charged: ${e.message}`)), MINUTE));
    return true;
  }

  async decline(userId: string, callId: string) {
    const c = await this.mine(callId, userId);
    if (c.calleeId !== userId) throw fail(403, 'NOT_ALLOWED', 'Only the person being called can decline');
    await this.finish(callId, 'DECLINED');
  }

  /**
   * A video call becomes a voice call because someone's camera stayed blocked by the face check
   * (the app's call guard). Either person can ask. Minutes from the next one are charged as voice.
   */
  async toVoice(userId: string, callId: string) {
    const c = await this.mine(callId, userId);
    const n = await this.db.call.updateMany({ where: { id: callId, video: true, endedAt: null }, data: { video: false, videoOffAt: new Date() } });
    if (n.count) for (const id of [c.callerId, c.calleeId]) this.realtime.toUser(id, 'call:voice', { callId });
  }

  /** iPhones can't stop screenshots, only report them: the other person is told. */
  async screenshot(userId: string, callId: string) {
    const c = await this.mine(callId, userId);
    if (c.endedAt) return;
    await this.limiter.hit(`shot:${userId}`, 30, 3600);
    const p = await this.db.profile.findUnique({ where: { userId } });
    this.realtime.toUser(c.callerId === userId ? c.calleeId : c.callerId, 'screenshot', { roomId: null, callId, name: p?.name ?? '' });
  }

  /** Hanging up. A caller who hangs up before an answer leaves a missed call. */
  async end(userId: string, callId: string) {
    await this.mine(callId, userId);
    await this.finish(callId, 'MISSED', true);
  }

  /**
   * `ifRinging`: the status applies only to a call nobody answered; answered calls just end.
   * Paid calls are already charged for every minute that started, so ending charges nothing.
   * `endedAt` is earlier than now for a call that turns out to have been lost.
   */
  async finish(callId: string, status: 'MISSED' | 'DECLINED', ifRinging = false, reason?: 'NO_SPARKS', endedAt = new Date()) {
    clearTimeout(this.timers.get(callId)); this.timers.delete(callId);
    const ended = await this.db.$transaction(async (tx) => {
      const c = await tx.call.findUnique({ where: { id: callId } });
      if (!c || c.endedAt) return null;
      await lock(tx, `plan:${c.callerId}`);
      const next = ifRinging && c.status !== 'RINGING' ? c.status : status;
      const n = await tx.call.updateMany({ where: { id: callId, endedAt: null }, data: { status: next, endedAt } });
      if (!n.count) return null;
      return { c, next };
    });
    if (!ended) return;
    const { c, next } = ended;
    for (const id of [c.callerId, c.calleeId]) this.realtime.toUser(id, 'call:ended', { callId, status: next, ...(reason ? { reason } : {}) });
  }

  /**
   * Ends every open call someone is on (or only those with `otherId`), inside the transaction of a
   * ban, a block or an account deletion. Takes the callers' locks, so call it before changing any
   * user, and nothing is charged afterwards. Pass the result to `announceEnded` once committed.
   */
  async endOpen(tx: Tx, userId: string, otherId?: string): Promise<Call[]> {
    const where = { endedAt: null, OR: [{ callerId: userId, calleeId: otherId }, { callerId: otherId, calleeId: userId }] };
    const open = await tx.call.findMany({ where });
    for (const id of [...new Set(open.map((c) => c.callerId))].sort()) await lock(tx, `plan:${id}`);
    const ids = open.map((c) => c.id), endedAt = new Date();
    await tx.call.updateMany({ where: { id: { in: ids }, endedAt: null, status: 'RINGING' }, data: { status: 'MISSED', endedAt } });
    await tx.call.updateMany({ where: { id: { in: ids }, endedAt: null }, data: { endedAt } });
    return tx.call.findMany({ where: { id: { in: ids } } });
  }

  announceEnded(calls: Call[]) {
    for (const c of calls) {
      clearTimeout(this.timers.get(c.id)); this.timers.delete(c.id);
      for (const id of [c.callerId, c.calleeId]) this.realtime.toUser(id, 'call:ended', { callId: c.id, status: c.status });
    }
  }

  /** `talk`: only Calling-area calls; otherwise only dating calls. */
  async history(userId: string, talk = false): Promise<CallInfo[]> {
    const calls = await this.db.call.findMany({ where: { talk, OR: [{ callerId: userId }, { calleeId: userId }] }, orderBy: { createdAt: 'desc' }, take: 50 });
    const others = await this.db.user.findMany({ where: { id: { in: calls.map((c) => (c.callerId === userId ? c.calleeId : c.callerId)) }, status: 'ACTIVE' }, include: fullUser });
    const byId = new Map(others.map((u) => [u.id, u]));
    return calls.flatMap((c) => {
      const o = byId.get(c.callerId === userId ? c.calleeId : c.callerId);
      return o?.profile?.name ? [this.toInfo(c, userId, o)] : [];
    });
  }
}
