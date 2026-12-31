import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Message as Row, MessageKind, Prisma } from '@prisma/client';
import type { Checkin, DateSuggestion, GroupSummary, Message, Person, RoomSummary } from '@app/shared';
import { fail, isUniqueViolation, PrismaService, RateLimiter } from '../common';
import { MediaStore } from '../profiles/media';
import { FullUser, fullUser, ProfilesService, settingsOf } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';

const PAGE = 40;
const notFound = () => fail(404, 'ROOM_NOT_FOUND', 'This chat is no longer available');
/** A date is asked about from an hour after its start. */
const CHECKIN_AFTER_MS = 3600_000;

@Injectable()
export class RoomsService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService, private readonly media: MediaStore,
    private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter,
  ) {}

  toMessage(m: Row): Message {
    return {
      id: m.id, roomId: m.roomId, senderId: m.senderId, clientId: m.clientId, kind: m.kind, body: m.body, createdAt: m.createdAt.toISOString(),
      mediaUrl: m.mediaId ? this.media.signedUrl(m.mediaId) : null, durationMs: m.durationMs,
      date: m.kind === 'DATE' ? (m.meta as unknown as DateSuggestion) : null,
    };
  }

  person(u: FullUser): Person {
    const pub = this.profiles.toPublic(u);
    return { userId: u.id, name: pub.name, age: pub.age, photo: pub.photos[0] ?? null, verified: pub.verified };
  }
  /** The Calling area shows people by their illustrated avatar, never by their photos. */
  talkPerson(u: FullUser): Person { return { ...this.person(u), photo: this.profiles.avatarOf(u) }; }

  /**
   * A room id is not authorization. Blocking and unmatching close dating rooms, so an open room
   * implies neither happened. A closed private room can still be read by its members, not written to.
   */
  async members(roomId: string, userId: string, write = true) {
    const room = await this.db.room.findUnique({ where: { id: roomId }, include: { members: true } });
    if (!room || !room.members.some((m) => m.userId === userId)) throw notFound();
    if (room.closedAt && (write || room.type !== 'GROUP')) throw notFound();
    return room.members;
  }

  /** One-to-one chats with matches. */
  async list(userId: string): Promise<RoomSummary[]> {
    const rooms = await this.db.room.findMany({
      where: { type: 'DATING', closedAt: null, members: { some: { userId } } },
      include: { members: { include: { user: { include: fullUser } } }, messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
    });
    const counts = await this.unread(userId);
    const now = new Date();
    return rooms.flatMap((r) => {
      const other = r.members.find((m) => m.userId !== userId), me = r.members.find((m) => m.userId === userId);
      if (!other || other.user.status !== 'ACTIVE') return [];
      const u = other.user;
      return [{
        id: r.id, createdAt: r.createdAt.toISOString(), unread: counts.get(r.id) ?? 0,
        lastMessage: r.messages[0] ? this.toMessage(r.messages[0]) : null,
        // With read receipts off, people neither show when they read nor see when others did.
        otherReadAt: settingsOf(u).readReceipts && settingsOf(me!.user).readReceipts ? other.lastReadAt?.toISOString() ?? null : null,
        other: this.profiles.toPublic(u), hidden: !!me!.hiddenAt,
        otherCallsUntil: u.callsUntil && u.callsUntil > now && (!u.callsFrom || u.callsFrom <= now) ? u.callsUntil.toISOString() : null,
      }];
    }).sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt));
  }

  /** Duo chats and private rooms, closed private rooms included so they can still be read. */
  async groups(userId: string): Promise<GroupSummary[]> {
    const rooms = await this.db.room.findMany({
      where: { type: { in: ['DUO', 'GROUP'] }, members: { some: { userId } }, OR: [{ closedAt: null }, { type: 'GROUP' }] },
      include: { members: { include: { user: { include: fullUser } } }, messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 } },
    });
    const counts = await this.unread(userId);
    return rooms.map((r) => {
      const others = r.members.filter((m) => m.userId !== userId && m.user.status === 'ACTIVE' && m.user.profile?.name);
      return {
        id: r.id, type: r.type as GroupSummary['type'], ownerId: r.ownerId, closedAt: r.closedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
        name: r.name ?? others.map((m) => m.user.profile!.name).join(', '),
        members: others.map((m) => this.person(m.user)), lastMessage: r.messages[0] ? this.toMessage(r.messages[0]) : null,
        unread: r.closedAt ? 0 : counts.get(r.id) ?? 0, hidden: !!r.members.find((m) => m.userId === userId)?.hiddenAt,
      };
    }).sort((a, b) => (b.lastMessage?.createdAt ?? b.createdAt).localeCompare(a.lastMessage?.createdAt ?? a.createdAt));
  }

  /** Unread messages per open room. */
  unreadCounts(userId: string) { return this.unread(userId); }

  private async unread(userId: string) {
    const rows = await this.db.$queryRaw<{ room_id: string; n: number }[]>`
      SELECT m.room_id, count(*)::int AS n FROM messages m
      JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = ${userId}::uuid
      JOIN rooms r ON r.id = m.room_id AND r.closed_at IS NULL
      WHERE m.sender_id <> ${userId}::uuid AND (rm.last_read_at IS NULL OR m.created_at > rm.last_read_at)
      GROUP BY m.room_id`;
    return new Map(rows.map((u) => [u.room_id, u.n]));
  }

  /** Newest first. Pass the oldest message id you have as `before` to page back. */
  async messages(roomId: string, userId: string, before?: string): Promise<Message[]> {
    await this.members(roomId, userId, false);
    let where: Prisma.MessageWhereInput = { roomId };
    if (before) {
      const at = await this.db.message.findFirst({ where: { id: before, roomId } });
      if (!at) throw fail(400, 'INVALID_INPUT', 'Unknown message');
      where = { roomId, OR: [{ createdAt: { lt: at.createdAt } }, { createdAt: at.createdAt, id: { lt: at.id } }] };
    }
    const rows = await this.db.message.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: PAGE });
    return rows.map((m) => this.toMessage(m));
  }

  /** Every kind of message goes through here. clientId makes a retried send idempotent. */
  private async insert(roomId: string, userId: string, clientId: string, data: { kind?: MessageKind; body?: string; mediaId?: string; durationMs?: number; meta?: Prisma.InputJsonValue }) {
    const members = await this.members(roomId, userId);
    await this.limiter.hit(`msg:${userId}`, 60, 60);
    let row: Row;
    try {
      row = await this.db.$transaction(async (tx) => {
        // Held until commit, so a block or unmatch cannot slip in between the check and the insert.
        const open = await tx.$queryRaw<unknown[]>`SELECT 1 FROM rooms WHERE id = ${roomId}::uuid AND closed_at IS NULL FOR SHARE`;
        if (!open.length) throw notFound();
        return tx.message.create({ data: { roomId, senderId: userId, clientId, ...data } });
      });
    } catch (e) {
      const sent = isUniqueViolation(e) && await this.db.message.findFirst({ where: { senderId: userId, clientId, roomId } });
      if (sent) return { message: this.toMessage(sent), fresh: false };
      throw e;
    }
    const message = this.toMessage(row);
    for (const m of members) this.realtime.toUser(m.userId, 'message:new', message);
    return { message, fresh: true };
  }

  async send(roomId: string, userId: string, clientId: string, body: string): Promise<Message> {
    return (await this.insert(roomId, userId, clientId, { body })).message;
  }

  /** Photos and voice notes. The file is saved first and removed again if the message is a retry or fails. */
  async sendMedia(roomId: string, userId: string, clientId: string, kind: 'PHOTO' | 'VOICE', file: Buffer | undefined, durationMs?: number) {
    if (!file) throw fail(400, 'NO_FILE', kind === 'PHOTO' ? 'Choose a photo' : 'Record a voice note');
    await this.members(roomId, userId);
    await this.limiter.hit(`media:${userId}`, 60, 3600);
    const mediaId = randomUUID();
    if (kind === 'PHOTO') await this.media.save(mediaId, file); else await this.media.saveAudio(mediaId, file);
    try {
      const r = await this.insert(roomId, userId, clientId, { kind, mediaId, durationMs });
      if (!r.fresh) await this.media.remove(mediaId);
      return r.message;
    } catch (e) {
      await this.media.remove(mediaId);
      throw e;
    }
  }

  /** Suggest a date in a one-to-one chat; the other person accepts or declines. */
  async suggestDate(roomId: string, userId: string, clientId: string, place: string, at: string) {
    const room = await this.db.room.findUnique({ where: { id: roomId } });
    if (room?.type !== 'DATING') throw notFound();
    const date: DateSuggestion = { place, at: new Date(at).toISOString(), status: 'PENDING' };
    return (await this.insert(roomId, userId, clientId, { kind: 'DATE', body: place, meta: date as unknown as Prisma.InputJsonValue })).message;
  }

  async replyDate(roomId: string, messageId: string, userId: string, accept: boolean) {
    const members = await this.members(roomId, userId);
    const row = await this.db.$transaction(async (tx) => {
      const m = await tx.message.findFirst({ where: { id: messageId, roomId, kind: 'DATE' } });
      if (!m) throw fail(404, 'NOT_FOUND', 'Date not found');
      if (m.senderId === userId) throw fail(403, 'NOT_ALLOWED', 'The other person answers your suggestion');
      const date = m.meta as unknown as DateSuggestion;
      if (date.status !== 'PENDING') throw fail(409, 'ALREADY_ANSWERED', 'This date has already been answered');
      return tx.message.update({ where: { id: m.id }, data: { meta: { ...date, status: accept ? 'ACCEPTED' : 'DECLINED' } } });
    });
    const message = this.toMessage(row);
    for (const m of members) this.realtime.toUser(m.userId, 'message:updated', message);
    return message;
  }

  /** Accepted dates that have happened and that this person has not answered "Did you meet?" for. */
  async checkins(roomId: string, userId: string): Promise<Checkin[]> {
    await this.members(roomId, userId);
    const rows = await this.db.message.findMany({ where: { roomId, kind: 'DATE', checkins: { none: { userId } } }, orderBy: { createdAt: 'desc' }, take: 20 });
    return rows.flatMap((m) => {
      const d = m.meta as unknown as DateSuggestion;
      return d.status === 'ACCEPTED' && Date.parse(d.at) + CHECKIN_AFTER_MS < Date.now() ? [{ messageId: m.id, place: d.place, at: d.at }] : [];
    });
  }

  async checkin(roomId: string, messageId: string, userId: string, met: boolean) {
    await this.members(roomId, userId);
    const due = await this.checkins(roomId, userId);
    if (!due.some((c) => c.messageId === messageId)) throw fail(409, 'NOT_DUE', 'There is nothing to answer for this date');
    await this.db.dateCheckin.create({ data: { messageId, userId, met } });
  }

  async hide(roomId: string, userId: string, hidden: boolean) {
    await this.members(roomId, userId, false);
    await this.db.roomMember.update({ where: { roomId_userId: { roomId, userId } }, data: { hiddenAt: hidden ? new Date() : null } });
  }

  /** iPhones can't stop screenshots, only report them: everyone else in the chat is told. */
  async screenshot(roomId: string, userId: string) {
    const members = await this.members(roomId, userId);
    await this.limiter.hit(`shot:${userId}`, 30, 3600);
    const p = await this.db.profile.findUnique({ where: { userId } });
    for (const m of members) if (m.userId !== userId) this.realtime.toUser(m.userId, 'screenshot', { roomId, callId: null, name: p?.name ?? '' });
  }

  async markRead(roomId: string, userId: string) {
    const members = await this.members(roomId, userId);
    const lastReadAt = new Date();
    await this.db.roomMember.update({ where: { roomId_userId: { roomId, userId } }, data: { lastReadAt } });
    const reader = await this.db.settings.findUnique({ where: { userId } });
    // Always tell the reader's own devices, so their unread counts clear everywhere.
    const tell = reader && !reader.readReceipts ? members.filter((m) => m.userId === userId) : members;
    for (const m of tell) this.realtime.toUser(m.userId, 'message:read', { roomId, userId, readAt: lastReadAt.toISOString() });
  }
}
