import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { reportSchema } from '@app/shared';
import type { z } from 'zod';
import { fail, lock, lockPair, PrismaService, RateLimiter } from '../common';
import { CallsService } from '../calls/calls.service';
import { LikesService } from '../likes/likes.service';
import { MediaStore } from '../profiles/media';
import { ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { GroupsService } from '../rooms/groups.service';
import { panNeeded } from '../tds/tds';

@Injectable()
export class SafetyService {
  constructor(
    private readonly db: PrismaService, private readonly likes: LikesService, private readonly media: MediaStore,
    private readonly profiles: ProfilesService, private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter,
    private readonly calls: CallsService, private readonly groups: GroupsService,
  ) {}

  private async requireOther(userId: string, otherId: string) {
    if (userId === otherId) throw fail(400, 'INVALID_INPUT', 'You cannot do this to yourself');
    if (!(await this.db.user.findUnique({ where: { id: otherId } }))) throw fail(404, 'NOT_FOUND', 'User not found');
  }

  async block(blockerId: string, blockedId: string) {
    await this.requireOther(blockerId, blockedId);
    const { roomId, calls } = await this.db.$transaction(async (tx) => {
      await lockPair(tx, blockerId, blockedId);
      const calls = await this.calls.endOpen(tx, blockerId, blockedId);
      await tx.block.upsert({ where: { blockerId_blockedId: { blockerId, blockedId } }, create: { blockerId, blockedId }, update: {} });
      // Calls end, duo chats with both people close, and the blocked person leaves the blocker's private rooms.
      await tx.room.updateMany({ where: { type: { in: ['DUO', 'TALK'] }, closedAt: null, AND: [{ members: { some: { userId: blockerId } } }, { members: { some: { userId: blockedId } } }] }, data: { closedAt: new Date() } });
      await tx.roomMember.deleteMany({ where: { userId: blockedId, room: { type: 'GROUP', ownerId: blockerId } } });
      await tx.duo.updateMany({ where: { endedAt: null, OR: [{ userAId: blockerId, userBId: blockedId }, { userAId: blockedId, userBId: blockerId }] }, data: { endedAt: new Date() } });
      return { roomId: await this.likes.endMatch(tx, blockerId, blockedId), calls };
    });
    this.calls.announceEnded(calls);
    if (roomId) for (const id of [blockerId, blockedId]) this.realtime.toUser(id, 'match:ended', { roomId });
    for (const id of [blockerId, blockedId]) { this.realtime.toUser(id, 'groups:updated', {}); this.realtime.toUser(id, 'talk:updated', {}); }
  }

  async unblock(blockerId: string, blockedId: string) { await this.db.block.deleteMany({ where: { blockerId, blockedId } }); }

  async blocked(blockerId: string) {
    const blocks = await this.db.block.findMany({ where: { blockerId }, orderBy: { createdAt: 'desc' } });
    const people = await this.db.profile.findMany({ where: { userId: { in: blocks.map((b) => b.blockedId) } }, select: { userId: true, name: true } });
    const names = new Map(people.map((p) => [p.userId, p.name]));
    return blocks.map((b) => ({ userId: b.blockedId, name: names.get(b.blockedId) ?? null }));
  }

  async report(reporterId: string, r: z.output<typeof reportSchema>) {
    await this.requireOther(reporterId, r.userId);
    await this.limiter.hit(`report:${reporterId}`, 20, 86400);
    const them = await this.profiles.load(r.userId);
    const messages = await this.db.message.findMany({
      where: { room: { AND: [{ members: { some: { userId: reporterId } } }, { members: { some: { userId: r.userId } } }] } },
      orderBy: { createdAt: 'desc' }, take: 50, select: { senderId: true, body: true, createdAt: true },
    });
    const evidence = JSON.parse(JSON.stringify({
      profile: { name: them.profile?.name, bio: them.profile?.bio, prompts: them.prompts.map((p) => p.answer), photoIds: them.photos.map((p) => p.id) },
      messages,
    })) as Prisma.InputJsonObject;
    await this.db.report.create({ data: { reporterId, reportedId: r.userId, reason: r.reason, details: r.details, evidence } });
    if (r.alsoBlock) await this.block(reporterId, r.userId);
  }

  /** Erases personal data. The bare user row stays so other people's reports keep a valid subject. */
  async deleteAccount(userId: string) {
    const { photos, rooms, calls, groups } = await this.db.$transaction(async (tx) => {
      await lock(tx, `photos:${userId}`);
      const calls = await this.calls.endOpen(tx, userId);
      await lock(tx, `plan:${userId}`); // no payout can be asked for from here on
      const photos = await tx.photo.findMany({ where: { userId } });
      const selfies = await tx.verification.findMany({ where: { userId } });
      const panPhotos = await tx.kycCheck.findMany({ where: { userId, status: 'PENDING' }, select: { id: true } });
      // Tax records: the encrypted PAN of someone who was paid, or is about to be, stays, as the law requires; any other KYC goes.
      const keep = await panNeeded(tx, userId);
      await tx.kycCheck.deleteMany({ where: { userId, ...(keep ? { status: { not: 'APPROVED' } } : {}) } });
      const chatMedia = (await tx.message.findMany({ where: { senderId: userId, mediaId: { not: null } }, select: { mediaId: true } })).map((m) => ({ id: m.mediaId! }));
      await tx.duo.updateMany({ where: { endedAt: null, OR: [{ userAId: userId }, { userBId: userId }] }, data: { endedAt: new Date() } });
      await tx.room.updateMany({ where: { type: 'DUO', closedAt: null, members: { some: { userId } } }, data: { closedAt: new Date() } });
      const groups = await this.groups.leaveAll(tx, userId);
      const user = await tx.user.update({ where: { id: userId }, data: { status: 'DELETED', talkAvailable: false } });
      const rooms = await this.likes.endAllMatches(tx, userId);
      await tx.verification.deleteMany({ where: { userId } });
      await tx.message.deleteMany({ where: { senderId: userId } });
      await tx.like.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } });
      await tx.pass.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } });
      await tx.block.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } });
      await tx.photo.deleteMany({ where: { userId } });
      await tx.promptAnswer.deleteMany({ where: { userId } });
      await tx.preference.deleteMany({ where: { userId } });
      await tx.settings.deleteMany({ where: { userId } });
      await tx.profile.deleteMany({ where: { userId } });
      await tx.session.deleteMany({ where: { userId } });
      if (user.phone) await tx.otpRequest.deleteMany({ where: { phone: user.phone } });
      await tx.user.update({ where: { id: userId }, data: { phone: null, verifiedAt: null, kycAt: null, avatarId: null, avatarStatus: 'NONE', avatarConsentAt: null, avatarAt: null } });
      return { photos: [...photos, ...selfies, ...panPhotos, ...chatMedia, ...(user.avatarId ? [{ id: user.avatarId }] : [])], rooms, calls, groups };
    }, { timeout: 20_000 });
    await Promise.all(photos.map((p) => this.media.remove(p.id)));
    this.calls.announceEnded(calls);
    for (const r of rooms) this.realtime.toUser(r.other, 'match:ended', { roomId: r.roomId });
    await this.groups.announceLeft(groups, userId);
    this.realtime.disconnectUser(userId);
  }
}
