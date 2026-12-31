import { randomBytes, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Tokens } from '@app/shared';
import { config } from '../config';
import { fail, hmac, PrismaService, RateLimiter, safeEqual } from '../common';
import { RealtimeGateway } from '../realtime.gateway';
import { AccessService, Identity } from './access.service';
import { OtpSender } from './otp-sender';

const OTP_TTL_MS = 5 * 60_000;
const OTP_ATTEMPTS = 5;
const SESSION_TTL_MS = 60 * 24 * 3600_000;
const hashToken = (t: string) => hmac(config.JWT_SECRET, t);
const newToken = () => randomBytes(32).toString('base64url');

@Injectable()
export class AuthService {
  constructor(
    private readonly db: PrismaService, private readonly limiter: RateLimiter, private readonly sender: OtpSender,
    private readonly access: AccessService, private readonly realtime: RealtimeGateway,
  ) {}

  async requestOtp(phone: string, ip: string) {
    await this.limiter.hit(`otp:ip:${ip}`, 20, 3600);
    await this.limiter.hit(`otp:cooldown:${phone}`, 1, 30);
    await this.limiter.hit(`otp:phone:${phone}`, 5, 3600);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.otpRequest.create({
      data: { phone, codeHash: hmac(config.OTP_SECRET, `${phone}:${code}`), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });
    return this.sender.send(phone, code);
  }

  async verifyOtp(phone: string, code: string, ip: string): Promise<Tokens> {
    await this.limiter.hit(`otp:verify:${ip}`, 30, 600);
    const wrong = fail(400, 'OTP_INVALID', 'That code is wrong or has expired');
    const otp = await this.db.otpRequest.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
    if (!otp) throw wrong;
    // Count the attempt before comparing, so parallel guesses cannot exceed the limit.
    const attempt = await this.db.otpRequest.updateMany({
      where: { id: otp.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: OTP_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (!attempt.count || !safeEqual(otp.codeHash, hmac(config.OTP_SECRET, `${phone}:${code}`))) throw wrong;
    const claimed = await this.db.otpRequest.updateMany({ where: { id: otp.id, usedAt: null }, data: { usedAt: new Date() } });
    if (!claimed.count) throw wrong;

    const user = await this.db.user.upsert({ where: { phone }, create: { phone }, update: {} });
    if (user.status === 'UNDERAGE') throw fail(403, 'UNDERAGE', 'You must be 18 or older to use this app');
    if (user.status !== 'ACTIVE') throw fail(403, 'ACCOUNT_BLOCKED', 'This account is not available. Contact support to appeal.');

    const refreshToken = newToken();
    const session = await this.db.session.create({
      data: { userId: user.id, refreshHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
    });
    return { accessToken: await this.access.sign({ userId: user.id, sessionId: session.id }), refreshToken };
  }

  async refresh(token: string): Promise<Tokens> {
    const denied = fail(401, 'UNAUTHENTICATED', 'Please sign in again');
    const oldHash = hashToken(token);
    const session = await this.db.session.findUnique({ where: { refreshHash: oldHash }, include: { user: true } });
    if (!session) {
      const reused = await this.db.session.findUnique({ where: { previousHash: oldHash } });
      if (reused) await this.revoke(reused.id);
      throw denied;
    }
    if (session.user.status !== 'ACTIVE') throw denied;
    const refreshToken = newToken();
    const rotated = await this.db.session.updateMany({
      where: { id: session.id, refreshHash: oldHash, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { refreshHash: hashToken(refreshToken), previousHash: oldHash, expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
    });
    if (!rotated.count) throw denied;
    return { accessToken: await this.access.sign({ userId: session.userId, sessionId: session.id }), refreshToken };
  }

  logout(who: Identity) { return this.revoke(who.sessionId); }

  private async revoke(sessionId: string) {
    await this.db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    this.realtime.disconnectSession(sessionId);
  }
}
