import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Duo, Prisma } from '@prisma/client';
import { LIMITS } from '@app/shared';
import type { DuoCard, DuoCode, DuoLikeResult, DuosResult } from '@app/shared';
import { assertPublicText, fail, lock, orderedPair, PrismaService, RateLimiter, Tx } from '../common';
import { DiscoveryService } from '../discovery/discovery.service';
import { fullUser, ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { RoomsService } from '../rooms/rooms.service';

const CODE_TTL = 24 * 3600;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const active = (userId: string): Prisma.DuoWhereInput => ({ endedAt: null, OR: [{ userAId: userId }, { userBId: userId }] });
const partnerOf = (d: Duo, userId: string) => (d.userAId === userId ? d.userBId : d.userAId);

/**
 * Duo: two friends team up and meet another pair. Both pairs must fit each other person by
 * person, using the same eligibility as one-to-one Discover, and a mutual like opens a chat for four.
 */
@Injectable()
export class DuosService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService, private readonly discovery: DiscoveryService,
    private readonly rooms: RoomsService, private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter,
  ) {}

  /** A code a friend types to team up with you. The same code comes back until it expires. */
  async code(userId: string): Promise<DuoCode> {
    await this.profiles.requireComplete(userId);
    if ((await this.db.duo.count({ where: active(userId) })) >= LIMITS.maxDuos) throw fail(409, 'DUO_LIMIT', `You can have up to ${LIMITS.maxDuos} duos`);
    const existing = await this.limiter.get(`duo:mine:${userId}`);
    if (existing) {
      const [code, exp] = existing.split('|');
      if ((await this.limiter.get(`duo:code:${code}`)) === userId) return { code, expiresAt: exp };
    }
    const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    const expiresAt = new Date(Date.now() + CODE_TTL * 1000).toISOString();
    await this.limiter.put(`duo:code:${code}`, userId, CODE_TTL);
    await this.limiter.put(`duo:mine:${userId}`, `${code}|${expiresAt}`, CODE_TTL);
    return { code, expiresAt };
  }

  async join(userId: string, code: string) {
    await this.limiter.hit(`duo:join:${userId}`, 10, 3600);
    await this.profiles.requireComplete(userId);
    const friendId = await this.limiter.get(`duo:code:${code}`);
    if (!friendId) throw fail(404, 'CODE_INVALID', 'That code is wrong or has expired');
    if (friendId === userId) throw fail(400, 'INVALID_INPUT', 'Send this code to a friend');
    await this.profiles.requireComplete(friendId).catch(() => { throw fail(404, 'CODE_INVALID', 'That code is wrong or has expired'); });
    const [userAId, userBId] = orderedPair(userId, friendId);
    await this.db.$transaction(async (tx) => {
      await lock(tx, `duo:${userAId}`); await lock(tx, `duo:${userBId}`);
      const block = await tx.block.findFirst({ where: { OR: [{ blockerId: userId, blockedId: friendId }, { blockerId: friendId, blockedId: userId }] } });
      if (block) throw fail(404, 'CODE_INVALID', 'That code is wrong or has expired');
      if (await tx.duo.findFirst({ where: { userAId, userBId, endedAt: null } })) throw fail(409, 'ALREADY_DUO', 'You are already a duo');
      for (const id of [userId, friendId]) {
        if ((await tx.duo.count({ where: active(id) })) >= LIMITS.maxDuos) throw fail(409, 'DUO_LIMIT', `Each person can have up to ${LIMITS.maxDuos} duos`);
      }
      await tx.duo.create({ data: { userAId, userBId } });
    });
    await this.limiter.drop(`duo:code:${code}`);
    await this.limiter.drop(`duo:mine:${friendId}`);
    for (const id of [userId, friendId]) this.realtime.toUser(id, 'groups:updated', {});
  }

  async line(userId: string, duoId: string, line: string) {
    assertPublicText(line);
    const n = await this.db.duo.updateMany({ where: { id: duoId, ...active(userId) }, data: { line } });
    if (!n.count) throw fail(404, 'NOT_FOUND', 'Duo not found');
  }

  /** Ends the duo and closes the chats it opened with other duos. */
  async leave(userId: string, duoId: string) {
    const duo = await this.db.duo.findFirst({ where: { id: duoId, ...active(userId) } });
    if (!duo) throw fail(404, 'NOT_FOUND', 'Duo not found');
    const matches = await this.db.duoMatch.findMany({ where: { OR: [{ duoAId: duoId }, { duoBId: duoId }] }, include: { room: { include: { members: true } } } });
    await this.db.$transaction([
      this.db.duo.update({ where: { id: duoId }, data: { endedAt: new Date() } }),
      this.db.room.updateMany({ where: { id: { in: matches.map((m) => m.roomId) }, closedAt: null }, data: { closedAt: new Date() } }),
    ]);
    const tell = new Set([duo.userAId, duo.userBId, ...matches.flatMap((m) => m.room.members.map((x) => x.userId))]);
    for (const id of tell) this.realtime.toUser(id, 'groups:updated', {});
  }

  /** True when every person in `a` may be shown to every person in `b`. */
  private async fits(tx: Tx, a: string[], b: string[]) {
    for (const x of a) {
      const ok = await this.discovery.eligible(tx, x, Prisma.sql`AND p.user_id = ANY (${b}::uuid[])`);
      if (ok.length !== b.length) return false;
    }
    return true;
  }

  async list(userId: string): Promise<DuosResult> {
    await this.profiles.requireComplete(userId);
    const mine = await this.db.duo.findMany({ where: active(userId), orderBy: { createdAt: 'asc' } });
    const partners = await this.db.user.findMany({ where: { id: { in: mine.map((d) => partnerOf(d, userId)) }, status: 'ACTIVE' }, include: fullUser });
    const byId = new Map(partners.map((u) => [u.id, u]));
    const myDuos = mine.filter((d) => byId.get(partnerOf(d, userId))?.profile?.name);

    const discover: DuoCard[] = [];
    if (myDuos.length) {
      const people = new Set(myDuos.flatMap((d) => [d.userAId, d.userBId]));
      const ids = myDuos.map((d) => d.id);
      const [likes, matches] = await Promise.all([
        this.db.duoLike.findMany({ where: { OR: [{ fromDuoId: { in: ids } }, { toDuoId: { in: ids } }] } }),
        this.db.duoMatch.findMany({ where: { OR: [{ duoAId: { in: ids } }, { duoBId: { in: ids } }] } }),
      ]);
      const candidates = await this.db.duo.findMany({
        where: { endedAt: null, userAId: { notIn: [...people] }, userBId: { notIn: [...people] } }, orderBy: { createdAt: 'desc' }, take: 60,
      });
      const users = await this.db.user.findMany({ where: { id: { in: candidates.flatMap((c) => [c.userAId, c.userBId]) }, status: 'ACTIVE' }, include: fullUser });
      const u = new Map(users.map((x) => [x.id, x]));
      for (const c of candidates) {
        if (discover.length >= 10) break;
        const a = u.get(c.userAId), b = u.get(c.userBId);
        if (!a || !b) continue;
        for (const d of myDuos) {
          const matched = matches.some((m) => [m.duoAId, m.duoBId].includes(d.id) && [m.duoAId, m.duoBId].includes(c.id));
          const liked = likes.some((l) => l.fromDuoId === d.id && l.toDuoId === c.id);
          if (matched || liked || !(await this.fits(this.db, [d.userAId, d.userBId], [c.userAId, c.userBId]))) continue;
          discover.push({
            id: c.id, line: c.line, members: [this.profiles.toPublic(a), this.profiles.toPublic(b)], fromDuoId: d.id,
            likedYou: likes.some((l) => l.fromDuoId === c.id && l.toDuoId === d.id),
          });
          break;
        }
      }
      discover.sort((x, y) => Number(y.likedYou) - Number(x.likedYou));
    }
    return {
      mine: myDuos.map((d) => ({ id: d.id, line: d.line, partner: this.rooms.person(byId.get(partnerOf(d, userId))!), createdAt: d.createdAt.toISOString() })),
      discover,
    };
  }

  async like(userId: string, fromDuoId: string, toDuoId: string): Promise<DuoLikeResult> {
    const [duoAId, duoBId] = orderedPair(fromDuoId, toDuoId);
    const { roomId, people } = await this.db.$transaction(async (tx) => {
      await lock(tx, `duopair:${duoAId}:${duoBId}`);
      const from = await tx.duo.findFirst({ where: { id: fromDuoId, ...active(userId) } });
      const to = await tx.duo.findFirst({ where: { id: toDuoId, endedAt: null } });
      if (!from || !to) throw fail(404, 'NOT_AVAILABLE', 'This duo is no longer available');
      const people = [from.userAId, from.userBId, to.userAId, to.userBId];
      if (new Set(people).size !== 4 || !(await this.fits(tx, [from.userAId, from.userBId], [to.userAId, to.userBId]))) {
        throw fail(404, 'NOT_AVAILABLE', 'This duo is no longer available');
      }
      const done = await tx.duoMatch.findUnique({ where: { duoAId_duoBId: { duoAId, duoBId } } });
      if (done) return { roomId: done.roomId, people: [] };
      await tx.duoLike.upsert({ where: { fromDuoId_toDuoId: { fromDuoId, toDuoId } }, create: { fromDuoId, toDuoId, likedById: userId }, update: {} });
      const back = await tx.duoLike.findUnique({ where: { fromDuoId_toDuoId: { fromDuoId: toDuoId, toDuoId: fromDuoId } } });
      if (!back) return { roomId: null, people: [] };
      const room = await tx.room.create({ data: { type: 'DUO', members: { create: people.map((id) => ({ userId: id })) } } });
      await tx.duoMatch.create({ data: { duoAId, duoBId, roomId: room.id } });
      return { roomId: room.id, people };
    });
    for (const id of people) { this.realtime.toUser(id, 'groups:updated', {}); this.realtime.toUser(id, 'match:new', { roomId: roomId! }); }
    return { matched: !!roomId, roomId };
  }
}
