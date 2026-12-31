import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { VERIFY_POSES } from '@app/shared';
import type { Me, Pose } from '@app/shared';
import { fail, lock, PrismaService, RateLimiter } from '../common';
import { MediaStore } from './media';
import { ProfilesService } from './profiles.service';

const POSE_TTL_MS = 10 * 60_000;

/** A person compares the selfie with the photos. Automatic face matching can later pre-sort this queue. */
@Injectable()
export class VerificationService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService,
    private readonly media: MediaStore, private readonly limiter: RateLimiter,
  ) {}

  async start(userId: string): Promise<{ id: string; pose: Pose }> {
    const me = await this.profiles.requireComplete(userId);
    if (me.verifiedAt) throw fail(409, 'ALREADY_VERIFIED', 'You are already verified');
    await this.limiter.hit(`verify:${userId}`, 10, 86400);
    const pose = VERIFY_POSES[randomInt(VERIFY_POSES.length)].id;
    return this.db.$transaction(async (tx) => {
      await lock(tx, `verify:${userId}`);
      if (await tx.verification.findFirst({ where: { userId, status: 'PENDING' } })) {
        throw fail(409, 'VERIFICATION_PENDING', 'We are already checking your selfie');
      }
      await tx.verification.deleteMany({ where: { userId, status: 'STARTED' } });
      const v = await tx.verification.create({ data: { userId, pose } });
      return { id: v.id, pose };
    });
  }

  async submit(userId: string, id: string, file?: Buffer): Promise<Me> {
    if (!file) throw fail(400, 'NO_FILE', 'Take a selfie');
    // Claim first: on a double tap, the losing request must not touch the winner's file.
    const claimed = await this.db.verification.updateMany({
      where: { id, userId, status: 'STARTED', createdAt: { gt: new Date(Date.now() - POSE_TTL_MS) } }, data: { status: 'PENDING' },
    });
    if (!claimed.count) throw fail(409, 'POSE_EXPIRED', 'That took too long. Start again for a new pose.');
    try {
      await this.media.save(id, file);
    } catch (e) {
      await this.db.verification.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'STARTED' } });
      throw e;
    }
    return this.profiles.me(userId);
  }
}
