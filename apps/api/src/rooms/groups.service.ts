import { Injectable } from '@nestjs/common';
import type { GroupsResult } from '@app/shared';
import { LIMITS } from '@app/shared';
import { assertPublicText, fail, lock, PrismaService, Tx } from '../common';
import { fullUser } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';
import { RoomsService } from './rooms.service';

/**
 * Private rooms: someone names a room and invites people they are matched with. Members can
 * invite their own matches. The owner can close it; it then stays readable for its members.
 */
@Injectable()
export class GroupsService {
  constructor(private readonly db: PrismaService, private readonly rooms: RoomsService, private readonly realtime: RealtimeGateway) {}

  async list(userId: string): Promise<GroupsResult> {
    const [rooms, invites] = await Promise.all([
      this.rooms.groups(userId),
      this.db.roomInvite.findMany({
        where: { toId: userId, status: 'PENDING', room: { closedAt: null, type: 'GROUP' } },
        include: { room: { include: { _count: { select: { members: true } } } } }, orderBy: { createdAt: 'desc' },
      }),
    ]);
    const senders = await this.db.user.findMany({ where: { id: { in: invites.map((i) => i.fromId) }, status: 'ACTIVE' }, include: fullUser });
    const byId = new Map(senders.map((u) => [u.id, u]));
    return {
      rooms,
      invites: invites.flatMap((i) => {
        const from = byId.get(i.fromId);
        return from?.profile?.name ? [{
          id: i.id, roomId: i.roomId, roomName: i.room.name ?? '', memberCount: i.room._count.members, from: this.rooms.person(from), createdAt: i.createdAt.toISOString(),
        }] : [];
      }),
    };
  }

  async create(userId: string, name: string, invite: string[]) {
    assertPublicText(name);
    const room = await this.db.room.create({ data: { type: 'GROUP', name, ownerId: userId, members: { create: { userId } } } });
    if (invite.length) await this.invite(room.id, userId, invite);
    this.realtime.toUser(userId, 'groups:updated', {});
    return { id: room.id };
  }

  /** Only people the inviter is matched with, who have no block with anyone already in the room. */
  async invite(roomId: string, userId: string, userIds: string[]) {
    const invited = await this.db.$transaction(async (tx) => {
      await lock(tx, `room:${roomId}`);
      const room = await this.openGroup(tx, roomId, userId);
      const memberIds = room.members.map((m) => m.userId);
      const pending = await tx.roomInvite.count({ where: { roomId, status: 'PENDING' } });
      const fresh = userIds.filter((id) => !memberIds.includes(id));
      if (memberIds.length + pending + fresh.length > LIMITS.roomMembers) throw fail(409, 'ROOM_FULL', `A room holds up to ${LIMITS.roomMembers} people`);
      for (const toId of fresh) {
        const match = await tx.match.findFirst({ where: { endedAt: null, OR: [{ userAId: userId, userBId: toId }, { userAId: toId, userBId: userId }] } });
        if (!match) throw fail(403, 'NOT_MATCHED', 'You can only invite people you have matched with');
        await this.assertNoBlocks(tx, toId, memberIds);
        await tx.roomInvite.upsert({ where: { roomId_toId: { roomId, toId } }, create: { roomId, fromId: userId, toId }, update: { fromId: userId, status: 'PENDING', createdAt: new Date() } });
      }
      return fresh;
    });
    for (const id of invited) this.realtime.toUser(id, 'groups:updated', {});
  }

  async reply(inviteId: string, userId: string, accept: boolean) {
    const roomId = await this.db.$transaction(async (tx) => {
      const inv = await tx.roomInvite.findFirst({ where: { id: inviteId, toId: userId, status: 'PENDING' } });
      if (!inv) throw fail(404, 'NOT_FOUND', 'This invite is no longer open');
      await lock(tx, `room:${inv.roomId}`);
      if (accept) {
        const room = await tx.room.findUnique({ where: { id: inv.roomId }, include: { members: true } });
        if (!room || room.closedAt) throw fail(404, 'ROOM_NOT_FOUND', 'This room has closed');
        if (room.members.length >= LIMITS.roomMembers) throw fail(409, 'ROOM_FULL', 'This room is full');
        await this.assertNoBlocks(tx, userId, room.members.map((m) => m.userId));
        await tx.roomMember.create({ data: { roomId: inv.roomId, userId } });
      }
      await tx.roomInvite.update({ where: { id: inv.id }, data: { status: accept ? 'ACCEPTED' : 'DECLINED' } });
      return inv.roomId;
    });
    await this.notify(roomId, userId);
  }

  /** Leaving hands an owned room to another member; the last one out closes it. */
  async leave(roomId: string, userId: string) {
    if (!(await this.db.$transaction((tx) => this.removeMember(tx, roomId, userId)))) throw fail(404, 'ROOM_NOT_FOUND', 'Room not found');
    await this.notify(roomId, userId);
  }

  /** Leaves every private room and drops their invites, for a ban or account deletion. Returns the rooms, for `announceLeft`. */
  async leaveAll(tx: Tx, userId: string): Promise<string[]> {
    const rooms = await tx.roomMember.findMany({ where: { userId, room: { type: 'GROUP' } }, select: { roomId: true }, orderBy: { roomId: 'asc' } });
    for (const r of rooms) await this.removeMember(tx, r.roomId, userId);
    await tx.roomInvite.deleteMany({ where: { OR: [{ toId: userId }, { fromId: userId }] } });
    return rooms.map((r) => r.roomId);
  }
  async announceLeft(roomIds: string[], userId: string) { for (const id of roomIds) await this.notify(id, userId); }

  /** False when they were not in the room. */
  private async removeMember(tx: Tx, roomId: string, userId: string) {
    await lock(tx, `room:${roomId}`);
    const room = await tx.room.findUnique({ where: { id: roomId }, include: { members: true } });
    if (room?.type !== 'GROUP' || !room.members.some((m) => m.userId === userId)) return false;
    await tx.roomMember.delete({ where: { roomId_userId: { roomId, userId } } });
    const rest = room.members.filter((m) => m.userId !== userId);
    if (!rest.length) await tx.room.update({ where: { id: roomId }, data: { closedAt: room.closedAt ?? new Date() } });
    else if (room.ownerId === userId) await tx.room.update({ where: { id: roomId }, data: { ownerId: rest[0].userId } });
    return true;
  }

  async close(roomId: string, userId: string) {
    const room = await this.db.room.findUnique({ where: { id: roomId } });
    if (room?.type !== 'GROUP' || room.ownerId !== userId) throw fail(403, 'NOT_ALLOWED', 'Only the person who made the room can close it');
    await this.db.room.update({ where: { id: roomId }, data: { closedAt: room.closedAt ?? new Date() } });
    await this.db.roomInvite.updateMany({ where: { roomId, status: 'PENDING' }, data: { status: 'DECLINED' } });
    await this.notify(roomId, userId);
  }

  private async openGroup(tx: Tx, roomId: string, userId: string) {
    const room = await tx.room.findUnique({ where: { id: roomId }, include: { members: true } });
    if (room?.type !== 'GROUP' || room.closedAt || !room.members.some((m) => m.userId === userId)) throw fail(404, 'ROOM_NOT_FOUND', 'This room is no longer open');
    return room;
  }

  private async assertNoBlocks(tx: Tx, userId: string, others: string[]) {
    const block = await tx.block.findFirst({ where: { OR: [{ blockerId: userId, blockedId: { in: others } }, { blockedId: userId, blockerId: { in: others } }] } });
    if (block) throw fail(409, 'NOT_AVAILABLE', 'This person cannot join this room');
  }

  private async notify(roomId: string, userId: string) {
    const members = await this.db.roomMember.findMany({ where: { roomId } });
    for (const id of new Set([userId, ...members.map((m) => m.userId)])) this.realtime.toUser(id, 'groups:updated', {});
  }
}
