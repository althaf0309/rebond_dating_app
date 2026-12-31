import { createHash, createHmac, randomBytes } from 'node:crypto';
import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import type { AdminUser } from '@prisma/client';
import { fail, PrismaService, RateLimiter, safeEqual } from '../common';

export const SESSION_HOURS = 10;
export const COOKIE = 'admin_session';
const STEP_SECONDS = 30;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 32 base32 characters: 160 bits, as RFC 4226 recommends. */
export const newTotpSecret = () => [...randomBytes(32)].map((b) => B32[b % 32]).join('');
/** RFC 6238 code (SHA-1, 6 digits, 30 seconds), as used by every authenticator app. */
export function totp(secret: string, step: number) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest(), at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const currentStep = () => Math.floor(Date.now() / 1000 / STEP_SECONDS);
export const hashPassword = (p: string) => hash(p); // argon2id by default

@Injectable()
export class AdminAuth {
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));
  constructor(private readonly db: PrismaService, private readonly limiter: RateLimiter) {}

  async login(email: string, password: string, code: string, ip: string) {
    await this.limiter.hit(`admin:ip:${ip}`, 30, 900);
    await this.limiter.hit(`admin:email:${sha(email)}`, 10, 900);
    // One message for every failure, and a hash check even for unknown emails, so accounts cannot be probed.
    const denied = fail(401, 'ADMIN_LOGIN_FAILED', 'Wrong email, password or code');
    const admin = await this.db.adminUser.findUnique({ where: { email } });
    const passwordOk = await verify(admin?.passwordHash ?? (await this.decoy), password);
    if (!admin || admin.disabledAt || !passwordOk) throw denied;
    const now = currentStep(), step = [now, now - 1, now + 1].find((s) => safeEqual(totp(admin.totpSecret, s), code));
    if (!step) throw denied;
    const fresh = await this.db.adminUser.updateMany({ where: { id: admin.id, lastTotpStep: { lt: step } }, data: { lastTotpStep: step } });
    if (!fresh.count) throw denied;
    await this.db.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });
    const token = randomBytes(32).toString('base64url');
    await this.db.adminSession.create({ data: { adminId: admin.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + SESSION_HOURS * 3600_000) } });
    return { token, admin };
  }

  async authenticate(token?: string) {
    const s = token ? await this.db.adminSession.findUnique({ where: { tokenHash: sha(token) }, include: { admin: true } }) : null;
    if (!s || +s.expiresAt < Date.now() || s.admin.disabledAt) throw fail(401, 'ADMIN_UNAUTHENTICATED', 'Please sign in');
    return s.admin;
  }
  async logout(token?: string) { if (token) await this.db.adminSession.deleteMany({ where: { tokenHash: sha(token) } }); }
}

export const readCookie = (header: string | undefined) => header?.split(';').map((c) => c.trim().split('=')).find(([k]) => k === COOKIE)?.[1];
export const Admin = createParamDecorator((_: unknown, ctx: ExecutionContext): AdminUser => ctx.switchToHttp().getRequest().admin);

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AdminAuth) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    req.admin = await this.auth.authenticate(readCookie(req.headers.cookie));
    return true;
  }
}
/** For actions moderators may not take: money, PANs, the audit log, lifting bans, finding people by phone. Owners can do all of them. */
export function requireAdminRole(a: AdminUser) {
  if (a.role !== 'ADMIN' && a.role !== 'OWNER') throw fail(403, 'ADMIN_ONLY', 'Only an administrator can do this');
}
/** Staff accounts: only an owner can add, change or remove them. */
export function requireOwner(a: AdminUser) {
  if (a.role !== 'OWNER') throw fail(403, 'OWNER_ONLY', 'Only an owner can do this');
}
