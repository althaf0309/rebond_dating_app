import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  ArgumentsHost, Catch, ExceptionFilter, HttpException, Injectable, Logger,
  OnModuleDestroy, OnModuleInit, PipeTransform,
} from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import type { Response } from 'express';
import Redis from 'ioredis';
import { hasContactInfo } from '@app/shared';
import type { z } from 'zod';
import { config } from './config';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  onModuleInit() { return this.$connect(); }
  onModuleDestroy() { return this.$disconnect(); }
}
export type Tx = Prisma.TransactionClient;

/** Every error the app has to react to carries a stable `code`. */
export const fail = (status: number, code: string, message: string) => new HttpException({ code, message }, status);

/** For text strangers can see. Chat between matches is private and not filtered. */
export function assertPublicText(...texts: (string | undefined)[]) {
  if (texts.some((t) => t && hasContactInfo(t))) throw fail(400, 'CONTACT_INFO', 'Remove phone numbers, links and usernames');
}

@Injectable()
export class RateLimiter implements OnModuleDestroy {
  private readonly redis = new Redis(config.REDIS_URL);

  async hit(key: string, max: number, windowSeconds: number) {
    // One script, so a crash between INCR and EXPIRE cannot leave a key that never resets.
    const n = await this.redis.eval(
      "local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n",
      1, `rl:${key}`, windowSeconds,
    );
    if (Number(n) > max) throw fail(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');
  }
  /** Short-lived values such as Duo invite codes. */
  async put(key: string, value: string, ttlSeconds: number) { await this.redis.set(`kv:${key}`, value, 'EX', ttlSeconds); }
  get(key: string) { return this.redis.get(`kv:${key}`); }
  async drop(key: string) { await this.redis.del(`kv:${key}`); }
  async onModuleDestroy() { await this.redis.quit(); }
}

/** Serialises work on `key` until the surrounding transaction ends. */
export const lock = (tx: Tx, key: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
export const orderedPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
export const lockPair = (tx: Tx, a: string, b: string) => lock(tx, `pair:${orderedPair(a, b).join(':')}`);

export const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex');
export const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Age in whole years, in UTC to agree with Postgres age(current_date, dob). */
export function ageOn(dob: Date, now = new Date()) {
  const hadBirthday = now.getUTCMonth() > dob.getUTCMonth()
    || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() >= dob.getUTCDate());
  return now.getUTCFullYear() - dob.getUTCFullYear() - (hadBirthday ? 0 : 1);
}

export class Zod<S extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: S) {}
  transform(value: unknown): z.output<S> {
    const r = this.schema.safeParse(value);
    if (r.success) return r.data;
    const i = r.error.issues[0];
    throw fail(400, 'INVALID_INPUT', i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message);
  }
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (res.headersSent) return res.end();
    if (e instanceof HttpException) {
      const body = e.getResponse();
      const code = typeof body === 'object' && 'code' in body ? String(body.code) : 'HTTP_ERROR';
      return res.status(e.getStatus()).json({ code, message: e.message });
    }
    this.log.error(e instanceof Error ? e.stack : e);
    return res.status(500).json({ code: 'INTERNAL', message: 'Something went wrong' });
  }
}
