import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { kycSubmitSchema, Me } from '@app/shared';
import type { z } from 'zod';
import { fail, lock, PrismaService, RateLimiter } from '../common';
import { MediaStore } from '../profiles/media';
import { ProfilesService } from '../profiles/profiles.service';
import { checkColumns, isInvalid, PanVerifier } from './cashfree';
import { openPan, panHash, sealPan } from './pan';

/**
 * KYC for people who take paid calls: their PAN and a photo of the card, checked by an
 * administrator against their verified selfie and photos. Approved KYC is needed to turn on
 * taking calls and to withdraw earnings. The PAN is also what TDS on earnings will need.
 * Aadhaar is never asked for: storing it needs a licensed vault.
 */
@Injectable()
export class KycService {
  constructor(
    private readonly db: PrismaService, private readonly profiles: ProfilesService,
    private readonly media: MediaStore, private readonly limiter: RateLimiter, private readonly verifier: PanVerifier,
  ) {}

  /**
   * Checks an attempt's PAN with Cashfree and stores the answer. A PAN the Income Tax Department
   * does not hold as valid is rejected at once while still waiting for review, so the person can
   * fix a typo straight away. Anything else is left for the reviewer, who sees the answer. When
   * Cashfree is not set up or cannot answer, the review goes ahead without it.
   */
  async check(id: string): Promise<'INVALID' | 'CHECKED' | 'NOT_CHECKED'> {
    if (!this.verifier.enabled()) return 'NOT_CHECKED';
    const k = await this.db.kycCheck.findUniqueOrThrow({ where: { id } });
    const r = await this.verifier.verify(openPan(k.panEnc), k.name);
    if (isInvalid(r)) {
      const n = await this.db.kycCheck.updateMany({
        where: { id, status: 'PENDING' }, data: { ...checkColumns(r), status: 'REJECTED', rejectReason: 'PAN_INVALID', reviewedAt: new Date() },
      });
      if (n.count) { await this.media.remove(id); return 'INVALID'; }
    }
    await this.db.kycCheck.update({ where: { id }, data: checkColumns(r) });
    return r.ok ? 'CHECKED' : 'NOT_CHECKED';
  }

  /** After linking their PAN to Aadhaar, a person can have their approved PAN checked again (3 a day). */
  async recheck(userId: string): Promise<Me> {
    if (!this.verifier.enabled()) throw fail(404, 'NOT_AVAILABLE', 'PAN checks are not available');
    const k = await this.db.kycCheck.findFirst({ where: { userId, status: 'APPROVED' }, orderBy: { createdAt: 'desc' } });
    if (!k) throw fail(403, 'KYC_REQUIRED', 'Verify your identity (KYC) first');
    await this.limiter.hit(`kyc-check:${userId}`, 3, 86400);
    await this.check(k.id);
    return this.profiles.me(userId);
  }

  async submit(userId: string, b: z.output<typeof kycSubmitSchema>, file?: Buffer): Promise<Me> {
    if (!file) throw fail(400, 'NO_FILE', 'Add a photo of your PAN card');
    const u = await this.profiles.requireComplete(userId);
    if (!u.verifiedAt) throw fail(403, 'SELFIE_FIRST', 'Verify your photos with a selfie first');
    if (u.kycAt) throw fail(409, 'KYC_DONE', 'Your KYC is already approved');
    if (!u.profile!.dateOfBirth!.toISOString().startsWith(b.dateOfBirth)) {
      throw fail(400, 'DOB_MISMATCH', "That isn't the date of birth on your profile. If your profile is wrong, contact support.");
    }
    await this.limiter.hit(`kyc:${userId}`, 5, 86400);
    const id = randomUUID(), hash = panHash(b.pan);
    await this.media.save(id, file); // re-encoded, which also strips the photo's location
    try {
      await this.db.$transaction(async (tx) => {
        await lock(tx, `kyc:${userId}`);
        await lock(tx, `pan:${hash}`);
        if ((await tx.user.findUniqueOrThrow({ where: { id: userId } })).kycAt) throw fail(409, 'KYC_DONE', 'Your KYC is already approved');
        if (await tx.kycCheck.findFirst({ where: { userId, status: 'PENDING' } })) throw fail(409, 'KYC_PENDING', 'We are already checking your PAN card');
        if (await tx.kycCheck.findFirst({ where: { panHash: hash, userId: { not: userId }, status: { in: ['PENDING', 'APPROVED'] } } })) {
          throw fail(409, 'PAN_IN_USE', 'This PAN is already linked to another account');
        }
        await tx.kycCheck.create({ data: { id, userId, panEnc: sealPan(b.pan), panHash: hash, panLast4: b.pan.slice(-4), name: b.name } });
      });
    } catch (e) {
      await this.media.remove(id);
      throw e;
    }
    if ((await this.check(id)) === 'INVALID') {
      throw fail(422, 'PAN_INVALID', 'The Income Tax Department has no valid PAN with this number. Check it and try again.');
    }
    return this.profiles.me(userId);
  }
}
