import { CanActivate, createParamDecorator, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { fail, PrismaService, RateLimiter } from '../common';

export interface Identity { userId: string; sessionId: string }

@Injectable()
export class AccessService {
  constructor(private readonly jwt: JwtService, private readonly db: PrismaService) {}

  sign(who: Identity) { return this.jwt.signAsync({ sub: who.userId, sid: who.sessionId }, { expiresIn: '15m' }); }

  /** The session is checked on every request so sign-out and bans apply immediately, not at token expiry. */
  async authenticate(token: string): Promise<Identity> {
    const unauthorized = fail(401, 'UNAUTHENTICATED', 'Please sign in again');
    let claims: { sid: string };
    try { claims = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] }); } catch { throw unauthorized; }
    const session = await this.db.session.findUnique({ where: { id: claims.sid }, include: { user: true } });
    if (!session || session.revokedAt || session.user.status !== 'ACTIVE') throw unauthorized;
    if (Date.now() - +session.user.lastActiveAt > 5 * 60_000) {
      await this.db.user.update({ where: { id: session.userId }, data: { lastActiveAt: new Date() } });
    }
    return { userId: session.userId, sessionId: session.id };
  }
}

const PUBLIC = 'public';
/** Routes need a signed-in user unless marked @Public(). */
export const Public = () => SetMetadata(PUBLIC, true);
export const Who = createParamDecorator((_: unknown, ctx: ExecutionContext): Identity => ctx.switchToHttp().getRequest().who);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly access: AccessService, private readonly reflector: Reflector, private readonly limiter: RateLimiter) {}
  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() !== 'http') return true;
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const [scheme, token] = String(req.headers.authorization ?? '').split(' ');
    req.who = await this.access.authenticate(scheme === 'Bearer' ? token ?? '' : '');
    await this.limiter.hit(`user:${req.who.userId}`, 300, 60);
    return true;
  }
}
