import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { hasAbuse, hasHiddenWord, PLANS } from '@app/shared';
import type { BlurredLike, BouquetNote, IncomingLike, IncomingLikes, LikeInput, LikeResult, PassedProfile, PublicProfile, SentLike } from '@app/shared';
import { assertPublicText, fail, lock, lockPair, orderedPair, PrismaService, RateLimiter, Tx } from '../common';
import { DiscoveryService, istDayStart, toScorable } from '../discovery/discovery.service';
import { score } from '../discovery/scoring';
import { MediaStore } from '../profiles/media';
import { fullUser, ProfilesService, settingsOf } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';

@Injectable()
export class LikesService {
  constructor(
    private readonly db: PrismaService, private readonly discovery: DiscoveryService,
    private readonly profiles: ProfilesService, private readonly realtime: RealtimeGateway, private readonly limiter: RateLimiter,
    private readonly media: MediaStore,
  ) {}

  async like(userId: string, input: LikeInput): Promise<LikeResult> {
    const { toUserId, targetType, targetId, comment, bouquet = false } = input;
    assertPublicText(comment);
    const me = await this.profiles.requireComplete(userId);
    const [userAId, userBId] = orderedPair(userId, toUserId);

    const { result, isNew, likeId } = await this.db.$transaction(async (tx): Promise<{ result: LikeResult; isNew: boolean; likeId?: string }> => {
      await lock(tx, `likes:${userId}`); // daily limit
      await lockPair(tx, userId, toUserId); // two simultaneous likes must still produce a match
      const open = await tx.match.findFirst({ where: { userAId, userBId, endedAt: null } });
      const already = await tx.like.findUnique({ where: { fromId_toId: { fromId: userId, toId: toUserId } } });
      if (already) {
        const likesLeft = await this.discovery.likesLeft(tx, userId, me.plan);
        return { isNew: false, result: { matched: !!open, roomId: open?.roomId ?? null, likesLeft, notesLeft: await this.discovery.notesLeft(tx, userId, me.plan) } };
      }

      if (!(await this.discovery.eligible(tx, userId, Prisma.sql`AND p.user_id = ${toUserId}::uuid`)).length) {
        throw fail(404, 'NOT_AVAILABLE', 'This profile is no longer available');
      }
      const target = { where: { id: targetId, userId: toUserId } };
      const exists = targetType === 'PHOTO' ? await tx.photo.findFirst({ where: { ...target.where, status: 'APPROVED' } }) : await tx.promptAnswer.findFirst(target);
      if (!exists) throw fail(409, 'TARGET_CHANGED', 'They updated their profile. Refresh and try again.');

      const theirs = await tx.like.findUnique({ where: { fromId_toId: { fromId: toUserId, toId: userId } } });
      // A bouquet is bought separately, so it does not use up a daily like.
      if (bouquet) {
        const spent = await tx.user.updateMany({ where: { id: userId, bouquets: { gte: 1 } }, data: { bouquets: { decrement: 1 } } });
        if (!spent.count) throw fail(402, 'NO_BOUQUETS', 'Get a bouquet first');
      } else if (!theirs && (await this.discovery.likesLeft(tx, userId, me.plan)) === 0) {
        throw fail(429, 'LIKE_LIMIT', "You've used today's likes. They reset at midnight.");
      }
      if (comment && (await this.discovery.notesLeft(tx, userId, me.plan)) === 0) {
        throw fail(429, 'NOTE_LIMIT', "You've sent today's notes. Send the like without a note, or try again after midnight.");
      }
      const mine = await tx.like.create({ data: { fromId: userId, toId: toUserId, targetType, targetId, comment, bouquet, countsToLimit: !theirs && !bouquet } });
      await tx.pass.deleteMany({ where: { fromId: userId, toId: toUserId } });

      let roomId: string | null = null;
      if (theirs) {
        const room = await tx.room.create({ data: { type: 'DATING', members: { create: [{ userId }, { userId: toUserId }] } } });
        roomId = room.id;
        await tx.match.create({ data: { userAId, userBId, roomId } });
        // Comments sent with the likes become the first messages.
        const now = Date.now();
        const opening = [theirs, mine].flatMap((l, i) =>
          l.comment ? [{ roomId: room.id, senderId: l.fromId, clientId: randomUUID(), body: l.comment, createdAt: new Date(now + i) }] : []);
        if (opening.length) await tx.message.createMany({ data: opening });
      }
      return { isNew: true, likeId: mine.id, result: { matched: !!roomId, roomId, likesLeft: await this.discovery.likesLeft(tx, userId, me.plan), notesLeft: await this.discovery.notesLeft(tx, userId, me.plan) } };
    });
    if (isNew && result.roomId) for (const id of [userId, toUserId]) this.realtime.toUser(id, 'match:new', { roomId: result.roomId });
    // The proposal animation plays for them now if the app is open, otherwise next time (see bouquets()).
    if (isNew && bouquet) {
      void this.bouquets(toUserId).then((list) => { const b = list.find((x) => x.likeId === likeId); if (b) this.realtime.toUser(toUserId, 'bouquet:new', b); }).catch(() => {});
    }
    return result;
  }

  /**
   * Bouquets the person hasn't been shown yet, oldest first, from people who still appear to them
   * (the same eligibility and comment filters as the Likes tab).
   */
  async bouquets(userId: string): Promise<BouquetNote[]> {
    const me = await this.profiles.requireComplete(userId);
    const eligible = await this.discovery.eligible(this.db, userId, Prisma.sql`
      AND EXISTS (SELECT 1 FROM likes l WHERE l.from_id = p.user_id AND l.to_id = me.user_id AND l.bouquet AND l.bouquet_seen_at IS NULL)`);
    if (!eligible.length) return [];
    const s = settingsOf(me);
    const likes = (await this.db.like.findMany({ where: { toId: userId, bouquet: true, bouquetSeenAt: null, fromId: { in: eligible.map((e) => e.id) } }, orderBy: { createdAt: 'asc' }, take: 10 }))
      .filter((l) => !l.comment || !((s.commentFilter && hasAbuse(l.comment)) || hasHiddenWord(l.comment, s.hiddenWords)));
    const profiles = await this.db.profile.findMany({ where: { userId: { in: likes.map((l) => l.fromId) } } });
    const byId = new Map(profiles.map((p) => [p.userId, p]));
    return likes.flatMap((l) => { const p = byId.get(l.fromId); return p?.name && p.gender ? [{ likeId: l.id, name: p.name, gender: p.gender }] : []; });
  }

  /** The animation was shown: every bouquet waiting for this person counts as seen. */
  async bouquetsSeen(userId: string) {
    await this.db.like.updateMany({ where: { toId: userId, bouquet: true, bouquetSeenAt: null }, data: { bouquetSeenAt: new Date() } });
  }

  /** Active people, with a complete profile, who haven't blocked or been blocked by this person. */
  private async shownTo(userId: string, ids: string[]) {
    const blocks = await this.db.block.findMany({ where: { OR: [{ blockerId: userId, blockedId: { in: ids } }, { blockedId: userId, blockerId: { in: ids } }] } });
    const hidden = new Set(blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId)));
    const users = await this.db.user.findMany({
      where: { id: { in: ids.filter((id) => !hidden.has(id)) }, status: 'ACTIVE', photos: { some: { status: 'APPROVED' } }, profile: { name: { not: null }, dateOfBirth: { not: null }, gender: { not: null } } },
      include: fullUser,
    });
    return new Map(users.map((u) => [u.id, u]));
  }

  /** Profile area: the people you liked, newest first. */
  async sent(userId: string): Promise<SentLike[]> {
    const likes = await this.db.like.findMany({ where: { fromId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
    const ids = likes.map((l) => l.toId), people = await this.shownTo(userId, ids);
    const matches = await this.db.match.findMany({ where: { endedAt: null, OR: [{ userAId: userId, userBId: { in: ids } }, { userBId: userId, userAId: { in: ids } }] } });
    const matched = new Set(matches.map((m) => (m.userAId === userId ? m.userBId : m.userAId)));
    return likes.flatMap((l) => {
      const u = people.get(l.toId);
      return u ? [{ profile: this.profiles.toPublic(u), at: l.createdAt.toISOString(), bouquet: l.bouquet, matched: matched.has(l.toId) }] : [];
    });
  }

  /** Profile area: the people you passed, newest first. */
  async passed(userId: string): Promise<PassedProfile[]> {
    const passes = await this.db.pass.findMany({ where: { fromId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
    const people = await this.shownTo(userId, passes.map((p) => p.toId));
    return passes.flatMap((p) => { const u = people.get(p.toId); return u ? [{ profile: this.profiles.toPublic(u), at: p.createdAt.toISOString() }] : []; });
  }

  /** Takes back a pass: they can appear in Discover again (and their like shows in Likes). */
  async unpass(userId: string, toId: string) {
    await this.db.pass.deleteMany({ where: { fromId: userId, toId } });
  }

  async pass(userId: string, toId: string) {
    if (!(await this.db.user.findUnique({ where: { id: toId } }))) throw fail(404, 'NOT_AVAILABLE', 'This profile is no longer available');
    await this.db.pass.upsert({
      where: { fromId_toId: { fromId: userId, toId } }, create: { fromId: userId, toId }, update: { createdAt: new Date() },
    });
  }

  /**
   * Brings back the last person passed in the past day. Free accounts get one a day; paid plans
   * have no limit. Returns the profile when they can still be shown.
   */
  async undo(userId: string): Promise<{ profile: PublicProfile | null }> {
    const me = await this.profiles.requireComplete(userId);
    const last = await this.db.pass.findFirst({ where: { fromId: userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: 'desc' } });
    if (!last) throw fail(404, 'NOTHING_TO_UNDO', 'There is nobody to bring back');
    const max = PLANS[me.plan].undoPerDay;
    if (max !== null) {
      await this.limiter.hit(`undo:${userId}:${istDayStart()}`, max, 86_400).catch(() => {
        throw fail(429, 'UNDO_LIMIT', 'Free accounts can undo once a day. Paid plans have unlimited undo.');
      });
    }
    await this.db.pass.deleteMany({ where: { fromId: userId, toId: last.toId } });
    const ok = await this.discovery.eligible(this.db, userId, Prisma.sql`AND p.user_id = ${last.toId}::uuid`);
    if (!ok.length) return { profile: null };
    return { profile: this.profiles.toPublic(await this.profiles.load(last.toId)) };
  }

  async incoming(userId: string): Promise<IncomingLikes> {
    const me = await this.profiles.requireComplete(userId);
    const eligible = await this.discovery.eligible(this.db, userId, Prisma.sql`
      AND EXISTS (SELECT 1 FROM likes l WHERE l.from_id = p.user_id AND l.to_id = me.user_id)
      AND NOT EXISTS (SELECT 1 FROM likes l WHERE l.from_id = me.user_id AND l.to_id = p.user_id)
      AND NOT EXISTS (SELECT 1 FROM passes x WHERE x.from_id = me.user_id AND x.to_id = p.user_id AND x.created_at > now() - interval '30 days')`);
    // The person's comment filters hide a like entirely, so the count leaves it out too.
    const s = settingsOf(me);
    const all = await this.db.like.findMany({ where: { toId: userId, fromId: { in: eligible.map((e) => e.id) } }, orderBy: { createdAt: 'desc' } });
    const likes = all.filter((l) => !l.comment || !((s.commentFilter && hasAbuse(l.comment)) || hasHiddenWord(l.comment, s.hiddenWords)));
    // The free plan sees blurred photos only, except for bouquets, which always show who sent them.
    const locked = !PLANS[me.plan].seesIncomingLikes;
    const visible = locked ? likes.filter((l) => l.bouquet) : likes;
    const blurred = locked ? await this.blurred(likes.filter((l) => !l.bouquet).slice(0, 60)) : [];
    if (locked && !visible.length) return { count: likes.length, likes: null, locked, blurred };

    const shown = visible.slice(0, 100), km = new Map(eligible.map((e) => [e.id, e.km]));
    const users = await this.db.user.findMany({ where: { id: { in: shown.map((l) => l.fromId) } }, include: fullUser });
    const byId = new Map(users.map((u) => [u.id, u])), mine = toScorable(me);
    const out = shown.map((l): IncomingLike => {
      const u = byId.get(l.fromId)!;
      return {
        profile: this.profiles.toPublic(u), targetType: l.targetType, targetId: l.targetId, comment: l.comment, createdAt: l.createdAt.toISOString(),
        fit: Math.min(1, Math.round(score(mine, toScorable(u), km.get(u.id)!, me.preferences!.maxDistanceKm) * 100) / 100),
        bouquet: l.bouquet, priority: PLANS[u.plan].rank,
      };
    });
    // Bouquets first, then likes from higher plans, then newest.
    out.sort((a, b) => Number(b.bouquet) - Number(a.bouquet) || b.priority - a.priority || b.createdAt.localeCompare(a.createdAt));
    return { count: likes.length, likes: out, locked, blurred };
  }

  /**
   * The sender's first approved photo, through a link that only serves a tiny blurred copy.
   * Nothing else about them is sent, so the free plan cannot work out who it is.
   */
  private async blurred(likes: { id: string; fromId: string; createdAt: Date }[]): Promise<BlurredLike[]> {
    const photos = await this.db.photo.findMany({ where: { userId: { in: likes.map((l) => l.fromId) }, status: 'APPROVED' }, orderBy: { position: 'asc' } });
    const first = new Map<string, string>();
    for (const p of photos) if (!first.has(p.userId)) first.set(p.userId, p.id);
    return likes.map((l) => {
      const photo = first.get(l.fromId);
      return { id: l.id, photoUrl: photo ? this.media.blurredUrl(photo) : null, createdAt: l.createdAt.toISOString() };
    });
  }

  /** Ends the match and closes its chat. Caller holds the pair lock. Returns the closed room. */
  async endMatch(tx: Tx, a: string, b: string) {
    const [userAId, userBId] = orderedPair(a, b);
    const match = await tx.match.findFirst({ where: { userAId, userBId, endedAt: null } });
    if (!match) return null;
    const now = new Date();
    await tx.match.update({ where: { id: match.id }, data: { endedAt: now } });
    await tx.room.update({ where: { id: match.roomId }, data: { closedAt: now } });
    return match.roomId;
  }

  /**
   * Ends every match a person has and closes their chats, for a ban or account deletion. Private
   * rooms stay open for the others: see GroupsService.leaveAll. Returns who to notify.
   */
  async endAllMatches(tx: Tx, userId: string) {
    const matches = await tx.match.findMany({ where: { endedAt: null, OR: [{ userAId: userId }, { userBId: userId }] } });
    const now = new Date();
    await tx.match.updateMany({ where: { id: { in: matches.map((m) => m.id) } }, data: { endedAt: now } });
    await tx.room.updateMany({ where: { type: { not: 'GROUP' }, members: { some: { userId } }, closedAt: null }, data: { closedAt: now } });
    return matches.map((m) => ({ roomId: m.roomId, other: m.userAId === userId ? m.userBId : m.userAId }));
  }

  async unmatch(userId: string, otherId: string) {
    const roomId = await this.db.$transaction(async (tx) => {
      await lockPair(tx, userId, otherId);
      return this.endMatch(tx, userId, otherId);
    });
    if (roomId) for (const id of [userId, otherId]) this.realtime.toUser(id, 'match:ended', { roomId });
  }
}
