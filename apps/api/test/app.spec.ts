import { createHmac, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DISTRICTS } from '@app/shared';
import type { BouquetNote, PassedProfile, ProfilePreview, PublicProfile, SentLike, CallInfo, Earnings, TalkResult, DiscoverResult, DuosResult, GroupsResult, IncomingLikes, LikeResult, Me, Message, OrderStart, RoomSummary, Tokens } from '@app/shared';
import Redis from 'ioredis';
import sharp from 'sharp';
import { io, Socket } from 'socket.io-client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AccessService } from '../src/auth/access.service';
import { PrismaService } from '../src/common';
import { MediaStore } from '../src/profiles/media';
import { CallsService } from '../src/calls/calls.service';
import { setup } from '../src/setup';
import { config } from '../src/config';

let app: NestExpressApplication, db: PrismaService, access: AccessService, redis: Redis, base: string;
const api = '/api/v1';

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = setup(mod.createNestApplication<NestExpressApplication>({ logger: ['error'], rawBody: true }));
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  db = app.get(PrismaService); access = app.get(AccessService); redis = new Redis(process.env.REDIS_URL!);
});
beforeEach(async () => {
  await redis.flushdb();
  await db.$executeRawUnsafe('TRUNCATE users, otp_requests, likes, passes, matches, rooms, blocks, reports, admin_users, audit_logs, duos, duo_likes, duo_matches, orders, prices CASCADE');
});
afterAll(async () => { await redis.quit(); await app.close(); });

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const call = (method: Method, path: string, token?: string, body?: object) => {
  const r = request(app.getHttpServer())[method](api + path);
  if (token) r.set('Authorization', `Bearer ${token}`);
  return body ? r.send(body) : r;
};
let n = 0;
const nextPhone = () => `+9190000${String(++n).padStart(5, '0')}`;
const jpeg = () => sharp({ create: { width: 40, height: 60, channels: 3, background: '#8B5CF6' } }).jpeg().toBuffer();
const years = (y: number, days = 0) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

interface U { id: string; token: string; photoId: string; promptId: string }
async function person(o: { gender?: 'MAN' | 'WOMAN'; wants?: ('MAN' | 'WOMAN')[]; age?: number; range?: [number, number]; district?: string; km?: number; plan?: 'FREE' | 'STANDARD' } = {}): Promise<U> {
  const gender = o.gender ?? 'WOMAN', d = DISTRICTS.find((x) => x.id === (o.district ?? 'ernakulam'))!;
  const user = await db.user.create({
    data: {
      phone: nextPhone(), plan: o.plan ?? 'FREE',
      profile: { create: { name: `P${n}`, gender, dateOfBirth: new Date(years(o.age ?? 27)), districtId: d.id, intention: 'LONG_TERM', languages: ['ml'], interests: ['music'] } },
      preferences: { create: { interestedIn: o.wants ?? [gender === 'MAN' ? 'WOMAN' : 'MAN'], minAge: o.range?.[0] ?? 20, maxAge: o.range?.[1] ?? 40, maxDistanceKm: o.km ?? 600 } },
      photos: { create: { position: 0, status: 'APPROVED' } }, prompts: { create: { promptId: 'get_along', answer: 'you laugh', position: 0 } },
      sessions: { create: { refreshHash: randomUUID(), expiresAt: new Date(Date.now() + 1e8) } },
    }, include: { sessions: true, photos: true, prompts: true },
  });
  await db.$executeRaw`UPDATE profiles SET location = ST_SetSRID(ST_MakePoint(${d.lng}::float8, ${d.lat}::float8), 4326)::geography WHERE user_id = ${user.id}::uuid`;
  return { id: user.id, token: await access.sign({ userId: user.id, sessionId: user.sessions[0].id }), photoId: user.photos[0].id, promptId: user.prompts[0].id };
}
const like = (from: U, to: U, comment?: string) => call('post', '/likes', from.token, { toUserId: to.id, targetType: 'PROMPT', targetId: to.promptId, ...(comment && { comment }) });
const seen = async (u: U) => ((await call('get', '/discover', u.token).expect(200)).body as DiscoverResult).profiles.map((p) => p.userId);
async function matched() {
  const a = await person(), b = await person({ gender: 'MAN' });
  await like(a, b).expect(200);
  const r = (await like(b, a).expect(200)).body as LikeResult;
  return { a, b, roomId: r.roomId! };
}
const send = (u: U, roomId: string, body = 'hi', clientId = randomUUID()) => call('post', `/rooms/${roomId}/messages`, u.token, { clientId, body });

describe('auth', () => {
  const signIn = async (phone: string) => {
    const { body } = await call('post', '/auth/otp/request', undefined, { phone }).expect(200);
    return (await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode }).expect(200)).body as Tokens;
  };
  test('OTP sign-in, single use, no access without a token', async () => {
    const phone = nextPhone();
    const { body } = await call('post', '/auth/otp/request', undefined, { phone }).expect(200);
    const t = (await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode }).expect(200)).body as Tokens;
    expect((await call('get', '/me', t.accessToken).expect(200)).body.phone).toBe(phone);
    await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode }).expect(400);
    await call('get', '/me').expect(401);
  });
  test('five wrong codes lock the OTP, even for the right code, under parallel guessing', async () => {
    const phone = nextPhone();
    const { body } = await call('post', '/auth/otp/request', undefined, { phone }).expect(200);
    const bad = body.devCode === '000000' ? '111111' : '000000';
    await Promise.all(Array.from({ length: 5 }, () => call('post', '/auth/otp/verify', undefined, { phone, code: bad }).expect(400)));
    await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode }).expect(400);
  });
  test('OTP requests are rate limited per phone', async () => {
    const phone = nextPhone();
    await call('post', '/auth/otp/request', undefined, { phone }).expect(200);
    await call('post', '/auth/otp/request', undefined, { phone }).expect(429);
  });
  test('refresh rotates; reusing an old token kills the session', async () => {
    const t1 = await signIn(nextPhone());
    const t2 = (await call('post', '/auth/refresh', undefined, { refreshToken: t1.refreshToken }).expect(200)).body as Tokens;
    await call('get', '/me', t2.accessToken).expect(200);
    await call('post', '/auth/refresh', undefined, { refreshToken: t1.refreshToken }).expect(401);
    await call('get', '/me', t2.accessToken).expect(401);
    await call('post', '/auth/refresh', undefined, { refreshToken: t2.refreshToken }).expect(401);
  });
  test('sign-out ends access immediately', async () => {
    const t = await signIn(nextPhone());
    await call('post', '/auth/logout', t.accessToken).expect(204);
    await call('get', '/me', t.accessToken).expect(401);
  });
});

describe('onboarding', () => {
  const fresh = async () => {
    const phone = nextPhone();
    const { body } = await call('post', '/auth/otp/request', undefined, { phone });
    return { phone, token: ((await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode })).body as Tokens).accessToken };
  };
  test('all steps complete a profile; photos lose EXIF and need a signed link', async () => {
    const { token } = await fresh();
    await call('get', '/discover', token).expect(403);
    await call('put', '/me/date-of-birth', token, { dateOfBirth: years(25) }).expect(200);
    await call('put', '/me/date-of-birth', token, { dateOfBirth: years(30) }).expect(409);
    await call('patch', '/me/profile', token, { name: 'Anu', gender: 'WOMAN', districtId: 'kollam', intention: 'LONG_TERM', languages: ['ml'] }).expect(200);
    await call('put', '/me/preferences', token, { interestedIn: ['MAN'], minAge: 24, maxAge: 32, maxDistanceKm: 200 }).expect(200);
    await call('put', '/me/prompts', token, { prompts: [{ promptId: 'perfect_sunday', answer: 'Beach' }] }).expect(200);
    const withGps = await sharp(await jpeg()).withExif({ IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer();
    expect((await sharp(withGps).metadata()).exif).toBeDefined();
    const me = (await request(app.getHttpServer()).post(`${api}/me/photos`).set('Authorization', `Bearer ${token}`).attach('photo', withGps, 'a.jpg').expect(201)).body as Me;
    expect(me.missing).toEqual([]);
    const img = await request(app.getHttpServer()).get(me.photos[0].url).expect(200);
    expect((await sharp(img.body).metadata()).exif).toBeUndefined();
    await call('get', `/media/${me.photos[0].id}`).expect(403);
    await call('delete', `/me/photos/${me.photos[0].id}`, token).expect(409);
    await call('get', '/discover', token).expect(200);
  });
  test('under 18 closes the account and the number cannot try again', async () => {
    const { phone, token } = await fresh();
    expect((await call('put', '/me/date-of-birth', token, { dateOfBirth: years(18, 1) }).expect(403)).body.code).toBe('UNDERAGE');
    await call('get', '/me', token).expect(401);
    await redis.flushdb();
    const { body } = await call('post', '/auth/otp/request', undefined, { phone }).expect(200);
    expect((await call('post', '/auth/otp/verify', undefined, { phone, code: body.devCode }).expect(403)).body.code).toBe('UNDERAGE');
  });
  test('rejects non-images and unknown fields', async () => {
    const { token } = await fresh();
    await request(app.getHttpServer()).post(`${api}/me/photos`).set('Authorization', `Bearer ${token}`).attach('photo', Buffer.from('<svg'), 'a.jpg').expect(400);
    await call('patch', '/me/profile', token, { plan: 'ELITE' }).expect(400);
  });
});

describe('discovery', () => {
  test('gender, age and distance must work both ways', async () => {
    const me = await person({ age: 27, range: [25, 30], km: 100 });
    const ok = await person({ gender: 'MAN', age: 28 });
    await person({ gender: 'WOMAN' });
    await person({ gender: 'MAN', wants: ['MAN'] });
    await person({ gender: 'MAN', age: 35 });
    await person({ gender: 'MAN', age: 28, range: [20, 24] });
    await person({ gender: 'MAN', age: 28, district: 'kasaragod' });
    await person({ gender: 'MAN', age: 28, district: 'thrissur', km: 10 });
    expect(await seen(me)).toEqual([ok.id]);
  });
  test('paused, passed, liked and blocked people are hidden', async () => {
    const me = await person();
    const [paused, passed, liked, blocked, blocker] = await Promise.all(Array.from({ length: 5 }, () => person({ gender: 'MAN' })));
    expect(await seen(me)).toHaveLength(5);
    await call('patch', '/me/profile', paused.token, { discoverable: false }).expect(200);
    await call('post', '/passes', me.token, { userId: passed.id }).expect(204);
    await like(me, liked).expect(200);
    await call('post', '/blocks', me.token, { userId: blocked.id }).expect(204);
    await call('post', '/blocks', blocker.token, { userId: me.id }).expect(204);
    expect(await seen(me)).toEqual([]);
    expect(await seen(blocked)).toEqual([]);
    await like(blocked, me).expect(404);
    await like(me, blocker).expect(404);
  });
  test('public profiles never leak phone, birth date or coordinates', async () => {
    const me = await person(); await person({ gender: 'MAN' });
    const text = JSON.stringify((await call('get', '/discover', me.token)).body);
    expect(text).not.toMatch(/\+91|dateOfBirth|phone|location|"lat"/);
  });
});

describe('your likes and passes', () => {
  test('the people you liked and passed, and taking a pass back', async () => {
    const me = await person(), a = await person({ gender: 'MAN' }), b = await person({ gender: 'MAN' }), c = await person({ gender: 'MAN' });
    await like(me, a).expect(200);
    await like(b, me).expect(200);
    await like(me, b).expect(200); // a match
    await call('post', '/passes', me.token, { userId: c.id }).expect(204);
    const sent = (await call('get', '/likes/sent', me.token).expect(200)).body as SentLike[];
    expect(sent.map((s) => [s.profile.userId, s.matched])).toEqual([[b.id, true], [a.id, false]]);
    expect(sent[0]).toMatchObject({ bouquet: false, at: expect.any(String), profile: { name: expect.any(String), photos: [expect.anything()] } });
    const passed = (await call('get', '/passes', me.token).expect(200)).body as PassedProfile[];
    expect(passed.map((p) => p.profile.userId)).toEqual([c.id]);
    // Blocking hides them from both lists.
    await call('post', '/blocks', me.token, { userId: a.id }).expect(204);
    expect(((await call('get', '/likes/sent', me.token)).body as SentLike[]).map((s) => s.profile.userId)).toEqual([b.id]);
    // Taking a pass back puts them in Discover again.
    expect(await seen(me)).not.toContain(c.id);
    await call('delete', `/passes/${c.id}`, me.token).expect(204);
    expect((await call('get', '/passes', me.token)).body).toEqual([]);
    expect(await seen(me)).toContain(c.id);
  });
});

describe('likes and matches', () => {
  test('mutual like matches once and carries both comments into chat', async () => {
    const a = await person(), b = await person({ gender: 'MAN' });
    expect((await like(a, b, 'Same!').expect(200)).body).toMatchObject({ matched: false, likesLeft: 9 });
    const r = (await like(b, a, 'Coffee?').expect(200)).body as LikeResult;
    expect(r).toMatchObject({ matched: true, likesLeft: 10 });
    expect((await like(b, a)).body.roomId).toBe(r.roomId);
    const msgs = (await call('get', `/rooms/${r.roomId}/messages`, a.token).expect(200)).body as Message[];
    expect(msgs.map((m) => m.body)).toEqual(['Coffee?', 'Same!']);
  });
  test('simultaneous likes always produce exactly one match', async () => {
    for (let i = 0; i < 8; i++) {
      const a = await person(), b = await person({ gender: 'MAN' });
      const rs = await Promise.all([like(a, b), like(b, a)]);
      expect(rs.map((r) => r.body.matched).sort()).toEqual([false, true]);
    }
    expect(await db.match.count()).toBe(8);
  });
  test('free plan gets 10 likes a day, even in parallel; liking back is free', async () => {
    const me = await person();
    const men = await Promise.all(Array.from({ length: 13 }, () => person({ gender: 'MAN' })));
    const rs = await Promise.all(men.slice(0, 12).map((m) => like(me, m)));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(10);
    expect(rs.filter((r) => r.body.code === 'LIKE_LIMIT')).toHaveLength(2);
    await like(men[12], me).expect(200);
    expect((await like(me, men[12]).expect(200)).body.matched).toBe(true);
  });
  test('notes (likes with a comment) have their own daily limit; 3 on Free', async () => {
    const me = await person();
    const men = await Promise.all(Array.from({ length: 5 }, () => person({ gender: 'MAN' })));
    for (const m of men.slice(0, 3)) await like(me, m, 'Hello').expect(200);
    expect((await like(me, men[3], 'Hello').expect(429)).body.code).toBe('NOTE_LIMIT');
    expect((await like(me, men[3]).expect(200)).body).toMatchObject({ notesLeft: 0, likesLeft: 6 });
    expect(((await call('get', '/discover', me.token)).body as DiscoverResult).notesLeft).toBe(0);
  });
  test('incoming likes: free sees only blurred photos, a paid plan sees people', async () => {
    const free = await person(), plus = await person({ plan: 'STANDARD' }), man = await person({ gender: 'MAN' });
    await like(man, free).expect(200); await like(man, plus, 'Hi').expect(200);
    const locked = (await call('get', '/likes/incoming', free.token)).body as IncomingLikes;
    expect(locked).toMatchObject({ count: 1, likes: null, locked: true, blurred: [{ photoUrl: expect.stringContaining('/media/blur/') }] });
    // Nothing that identifies the sender is sent.
    expect(JSON.stringify(locked)).not.toContain(man.id);
    expect(JSON.stringify(locked)).not.toContain(man.photoId);
    await app.get(MediaStore).save(man.photoId, await jpeg());
    const url = locked.blurred[0].photoUrl!;
    const img = await request(app.getHttpServer()).get(url).expect(200);
    expect((await sharp(img.body as Buffer).metadata()).width).toBe(240);
    // A changed token is refused, and a second fetch gives a different link to the same blur.
    await request(app.getHttpServer()).get(url.slice(0, -2) + (url.endsWith('AA') ? 'BB' : 'AA')).expect(403);
    const again = ((await call('get', '/likes/incoming', free.token)).body as IncomingLikes).blurred[0].photoUrl;
    expect(again).not.toBe(url);
    const r = (await call('get', '/likes/incoming', plus.token)).body as IncomingLikes;
    expect(r.likes![0]).toMatchObject({ comment: 'Hi', profile: { userId: man.id } });
  });
  test('the liked item must belong to that person', async () => {
    const a = await person(), b = await person({ gender: 'MAN' });
    await call('post', '/likes', a.token, { toUserId: b.id, targetType: 'PROMPT', targetId: a.promptId }).expect(409);
  });
});

describe('chat', () => {
  test('unread, read receipts, paging and idempotent retry', async () => {
    const { a, b, roomId } = await matched();
    const clientId = randomUUID();
    const [x, y] = await Promise.all([send(a, roomId, 'one', clientId), send(a, roomId, 'one', clientId)]);
    expect(x.body.id).toBe(y.body.id);
    for (let i = 0; i < 44; i++) await send(a, roomId, `m${i}`).expect(201);
    const rooms = async (u: U) => (await call('get', '/rooms', u.token).expect(200)).body as RoomSummary[];
    expect((await rooms(b))[0].unread).toBe(45);
    await call('post', `/rooms/${roomId}/read`, b.token).expect(204);
    expect((await rooms(b))[0].unread).toBe(0);
    expect((await rooms(a))[0].otherReadAt).not.toBeNull();
    const p1 = (await call('get', `/rooms/${roomId}/messages`, b.token)).body as Message[];
    const p2 = (await call('get', `/rooms/${roomId}/messages?before=${p1.at(-1)!.id}`, b.token)).body as Message[];
    expect([p1.length, p2.length]).toEqual([40, 5]);
    expect(new Set([...p1, ...p2].map((m) => m.id)).size).toBe(45);
  });
  test('a room id alone gives no access', async () => {
    const { roomId } = await matched(); const outsider = await person();
    await call('get', `/rooms/${roomId}/messages`, outsider.token).expect(404);
    await send(outsider, roomId).expect(404);
    await call('post', `/rooms/${roomId}/read`, outsider.token).expect(404);
  });
  test.each(['block', 'unmatch'])('%s closes the chat for both people', async (how) => {
    const { a, b, roomId } = await matched();
    await (how === 'block' ? call('post', '/blocks', a.token, { userId: b.id }) : call('delete', `/matches/${b.id}`, a.token)).expect(204);
    for (const u of [a, b]) {
      await send(u, roomId).expect(404);
      expect((await call('get', '/rooms', u.token)).body).toEqual([]);
      expect(await seen(u)).toEqual([]);
    }
  });
  test('socket delivers only to members and drops on sign-out', async () => {
    const { a, b, roomId } = await matched(); const outsider = await person();
    const open = (token: string) => new Promise<Socket>((ok, no) => {
      const s = io(base, { auth: { token }, transports: ['websocket'], forceNew: true, reconnection: false });
      s.once('connect', () => setTimeout(() => ok(s), 150)); s.once('connect_error', no);
    });
    const [sb, so, bad] = await Promise.all([open(b.token), open(outsider.token), open('nope')]);
    try {
      expect(bad.connected).toBe(false);
      const leaked = jest.fn(); so.onAny(leaked);
      const got = new Promise<Message>((ok) => sb.once('message:new', ok));
      await send(a, roomId, 'live').expect(201);
      expect((await got).body).toBe('live');
      const typing = jest.fn(); sb.on('typing', typing);
      so.emit('typing', { roomId });
      await new Promise((r) => setTimeout(r, 200));
      expect(leaked).not.toHaveBeenCalled(); expect(typing).not.toHaveBeenCalled();
      const dropped = new Promise((ok) => sb.once('disconnect', ok));
      await call('post', '/auth/logout', b.token).expect(204);
      await dropped;
    } finally { for (const s of [sb, so, bad]) s.disconnect(); }
  });
});

describe('safety', () => {
  test('report blocks by default and keeps evidence after the reported person deletes their account', async () => {
    const { a, b, roomId } = await matched();
    await send(b, roomId, 'something abusive').expect(201);
    await call('post', '/reports', a.token, { userId: b.id, reason: 'HARASSMENT' }).expect(204);
    await send(b, roomId).expect(404);
    await call('delete', '/account', b.token).expect(204);
    expect(JSON.stringify((await db.report.findFirstOrThrow()).evidence)).toContain('something abusive');
  });
  test('account deletion erases personal data and files, and frees the number', async () => {
    const { a, b, roomId } = await matched();
    await send(a, roomId, 'secret').expect(201);
    const me = (await request(app.getHttpServer()).post(`${api}/me/photos`).set('Authorization', `Bearer ${a.token}`).attach('photo', await jpeg(), 'a.jpg').expect(201)).body as Me;
    const file = join(process.env.UPLOAD_DIR!, `${me.photos[1].id}.jpg`);
    expect(existsSync(file)).toBe(true);
    await call('delete', '/account', a.token).expect(204);
    await call('get', '/me', a.token).expect(401);
    expect(existsSync(file)).toBe(false);
    const row = await db.user.findUniqueOrThrow({ where: { id: a.id }, include: { profile: true, photos: true, prompts: true, sessions: true, preferences: true } });
    expect(row).toMatchObject({ phone: null, status: 'DELETED', profile: null, preferences: null, photos: [], prompts: [], sessions: [] });
    expect(await db.message.count({ where: { senderId: a.id } })).toBe(0);
    expect((await call('get', '/rooms', b.token)).body).toEqual([]);
  });
});

describe('about you, dealbreakers and settings', () => {
  const prefs = (filters?: object) => ({ interestedIn: ['MAN'], minAge: 20, maxAge: 40, maxDistanceKm: 600, ...(filters && { filters }) });
  const sorted = async (u: U) => (await seen(u)).sort();
  test('religion and politics need consent, and withdrawing erases them', async () => {
    const me = await person();
    expect((await call('patch', '/me/profile', me.token, { religion: 'HINDU' }).expect(400)).body.code).toBe('CONSENT_REQUIRED');
    expect((await call('patch', '/me/profile', me.token, { religion: 'HINDU', sensitiveConsent: true }).expect(200)).body).toMatchObject({ religion: 'HINDU', sensitiveConsent: true });
    await call('patch', '/me/profile', me.token, { politics: 'MODERATE', work: '  ' }).expect(200);
    const after = (await call('delete', '/me/sensitive', me.token).expect(200)).body as Me;
    expect(after).toMatchObject({ religion: null, politics: null, work: null, sensitiveConsent: false });
    expect(await db.profile.findUnique({ where: { userId: me.id } })).toMatchObject({ religion: null, politics: null, sensitiveConsentAt: null });
  });
  test('more about you: details merge, clear one at a time, and show on the profile', async () => {
    const me = await person(), viewer = await person({ gender: 'MAN' });
    expect((await call('patch', '/me/profile', me.token, { details: { diet: 'VEG', pets: 'CAT' } }).expect(200)).body.details).toEqual({ diet: 'VEG', pets: 'CAT' });
    // Sending one keeps the others; null clears just that one.
    expect((await call('patch', '/me/profile', me.token, { details: { starSign: 'LEO', pets: null } }).expect(200)).body.details).toEqual({ diet: 'VEG', starSign: 'LEO' });
    // Unknown details and options are refused.
    expect((await call('patch', '/me/profile', me.token, { details: { diet: 'PIZZA' } })).status).toBe(400);
    expect((await call('patch', '/me/profile', me.token, { details: { shoeSize: '9' } })).status).toBe(400);
    // A stored option the catalog no longer has is dropped when read.
    await db.profile.update({ where: { userId: me.id }, data: { details: { diet: 'VEG', starSign: 'LEO', gone: 'X', sleep: 'NOT_AN_OPTION' } } });
    const found = ((await call('get', '/discover', viewer.token).expect(200)).body as DiscoverResult).profiles.find((p) => p.userId === me.id);
    expect(found?.details).toEqual({ diet: 'VEG', starSign: 'LEO' });
  });
  test('the profile preview is exactly what others see, and says what is hidden', async () => {
    const me = await person(), viewer = await person({ gender: 'MAN' });
    await call('patch', '/me/profile', me.token, { details: { pets: 'DOG' }, work: 'Nurse' }).expect(200);
    await db.photo.create({ data: { userId: me.id, position: 1, status: 'PENDING' } });
    const pre = (await call('get', '/me/preview', me.token).expect(200)).body as ProfilePreview;
    const seenBy = ((await call('get', '/discover', viewer.token).expect(200)).body as DiscoverResult).profiles.find((p) => p.userId === me.id);
    // Photo links are signed per request, so compare them by id.
    const strip = (p: PublicProfile) => ({ ...p, photos: p.photos.map((x) => x.id) });
    expect(strip(pre.profile)).toEqual(strip(seenBy!));
    expect(pre).toMatchObject({ hiddenPhotos: 1, hidden: [], profile: { work: 'Nurse', details: { pets: 'DOG' }, photos: [{ id: me.photoId }] } });
    // Hidden from Discover: the preview still shows the profile and says why.
    await call('patch', '/me/profile', me.token, { discoverable: false }).expect(200);
    expect((await call('get', '/me/preview', me.token).expect(200)).body.hidden).toEqual(['NOT_DISCOVERABLE']);
    await db.photo.updateMany({ where: { userId: me.id }, data: { status: 'PENDING' } });
    expect((await call('get', '/me/preview', me.token).expect(200)).body).toMatchObject({ hiddenPhotos: 2, hidden: ['NO_APPROVED_PHOTO', 'NOT_DISCOVERABLE'], profile: { photos: [] } });
  });
  test('contact details are refused in work too', async () => {
    const me = await person();
    expect((await call('patch', '/me/profile', me.token, { work: 'DM me on insta: @someone' }).expect(400)).body.code).toBe('CONTACT_INFO');
  });
  test('dealbreakers hide people in both directions; soft filters do not', async () => {
    const me = await person({ plan: 'STANDARD' });
    const [tall, short, unknown] = await Promise.all([person({ gender: 'MAN' }), person({ gender: 'MAN' }), person({ gender: 'MAN' })]);
    await call('patch', '/me/profile', tall.token, { heightCm: 182, smoking: 'NO' }).expect(200);
    await call('patch', '/me/profile', short.token, { heightCm: 160, smoking: 'NO' }).expect(200);
    await call('put', '/me/preferences', me.token, prefs({ height: { min: 170, max: 200, dealbreaker: true } })).expect(200);
    expect(await seen(me)).toEqual([tall.id]);
    expect(await seen(short)).toEqual([]);
    expect(await seen(tall)).toEqual([me.id]);
    await like(short, me).expect(404);
    await call('put', '/me/preferences', me.token, prefs({ height: { min: 170, max: 200, dealbreaker: false } })).expect(200);
    expect(await sorted(me)).toEqual([tall.id, short.id, unknown.id].sort());
    // Not answering does not meet a dealbreaker; languages match on any overlap.
    await call('put', '/me/preferences', me.token, prefs({ languages: { values: ['ml', 'en'], dealbreaker: true }, smoking: { values: ['NO'], dealbreaker: true } })).expect(200);
    expect(await sorted(me)).toEqual([tall.id, short.id].sort());
    // Saving preferences without filters keeps the saved filters.
    const kept = (await call('put', '/me/preferences', me.token, prefs()).expect(200)).body as Me;
    expect(kept.preferences!.filters.smoking).toEqual({ values: ['NO'], dealbreaker: true });
    await call('put', '/me/preferences', me.token, prefs({ height: { min: 190, max: 170, dealbreaker: true } })).expect(400);
    await call('put', '/me/preferences', me.token, prefs({ smoking: { values: ['MAYBE'], dealbreaker: true } })).expect(400);
  });
  test('comment filter and hidden words hide likes from the list and the count', async () => {
    const plus = await person({ plan: 'STANDARD' });
    const [a, b, c] = await Promise.all([person({ gender: 'MAN' }), person({ gender: 'MAN' }), person({ gender: 'MAN' })]);
    await like(a, plus, 'you fucking idiot').expect(200);
    await like(b, plus, 'Tell me the Pineapple story').expect(200);
    await like(c, plus).expect(200);
    const incoming = async () => (await call('get', '/likes/incoming', plus.token).expect(200)).body as IncomingLikes;
    const r = await incoming();
    expect(r.count).toBe(2);
    expect(r.likes!.every((l) => l.fit > 0 && l.fit <= 1 && !Number.isNaN(Date.parse(l.createdAt)))).toBe(true);
    await call('patch', '/me/settings', plus.token, { hiddenWords: ['pineapple'] }).expect(200);
    expect((await incoming()).likes!.map((l) => l.profile.userId)).toEqual([c.id]);
    await call('patch', '/me/settings', plus.token, { commentFilter: false }).expect(200);
    expect((await incoming()).likes!.map((l) => l.profile.userId).sort()).toEqual([a.id, c.id].sort());
  });
  test('turning off read receipts and last active hides them', async () => {
    const { a, b, roomId } = await matched();
    await send(a, roomId).expect(201);
    await call('post', `/rooms/${roomId}/read`, b.token).expect(204);
    const theirs = async () => ((await call('get', '/rooms', a.token).expect(200)).body as RoomSummary[])[0];
    expect((await theirs()).otherReadAt).not.toBeNull();
    expect((await theirs()).other.lastActiveAt).not.toBeNull();
    await call('patch', '/me/settings', b.token, { readReceipts: false, showLastActive: false }).expect(200);
    expect(await theirs()).toMatchObject({ otherReadAt: null, other: { lastActiveAt: null } });
  });
  test('standouts are full profiles kept out of the main feed', async () => {
    const me = await person(), plain = await person({ gender: 'MAN' }), full = await person({ gender: 'MAN' });
    await db.photo.create({ data: { userId: full.id, position: 1, status: 'APPROVED' } });
    await db.promptAnswer.create({ data: { userId: full.id, promptId: 'first_date', answer: 'a walk', position: 1 } });
    expect((await call('get', '/standouts', me.token).expect(200)).body.profiles.map((p: { userId: string }) => p.userId)).toEqual([full.id]);
    expect(await seen(me)).toEqual([plain.id]);
  });
  test('data export holds my data and nobody else\'s phone', async () => {
    const { a, b, roomId } = await matched();
    await send(a, roomId, 'hello there').expect(201);
    const out = (await call('get', '/me/export', a.token).expect(200)).body;
    expect(out.messagesSent.map((m: { body: string }) => m.body)).toContain('hello there');
    expect(out.account.phone).toMatch(/^\+91/);
    const bPhone = (await db.user.findUniqueOrThrow({ where: { id: b.id } })).phone!;
    expect(JSON.stringify(out)).not.toContain(bPhone);
  });
});

describe('chat extras', () => {
  const upload = (u: U, path: string, field: string, file: Buffer, fields: Record<string, string>) => {
    const r = request(app.getHttpServer()).post(api + path).set('Authorization', `Bearer ${u.token}`);
    for (const [k, v] of Object.entries(fields)) r.field(k, v);
    return r.attach(field, file, field === 'photo' ? 'a.jpg' : 'a.webm');
  };
  // The first bytes of a WebM file are enough for the format check.
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]);
  test('photos and voice notes are sent, served and retried safely', async () => {
    const { a, b, roomId } = await matched();
    const clientId = randomUUID();
    const p1 = await upload(a, `/rooms/${roomId}/photos`, 'photo', await jpeg(), { clientId }).expect(201);
    const p2 = await upload(a, `/rooms/${roomId}/photos`, 'photo', await jpeg(), { clientId }).expect(201);
    expect(p1.body.id).toBe(p2.body.id);
    expect(p1.body).toMatchObject({ kind: 'PHOTO', mediaUrl: expect.stringContaining('/media/') });
    await request(app.getHttpServer()).get(p1.body.mediaUrl).expect(200).expect('Content-Type', 'image/jpeg');
    const v = await upload(b, `/rooms/${roomId}/voice`, 'voice', webm, { clientId: randomUUID(), durationMs: '12000' }).expect(201);
    expect(v.body).toMatchObject({ kind: 'VOICE', durationMs: 12000 });
    await request(app.getHttpServer()).get(v.body.mediaUrl).expect(200).expect('Content-Type', 'audio/webm');
    expect((await upload(b, `/rooms/${roomId}/voice`, 'voice', Buffer.from('not audio at all'), { clientId: randomUUID(), durationMs: '900' })).body.code).toBe('BAD_AUDIO');
    const outsider = await person();
    await upload(outsider, `/rooms/${roomId}/photos`, 'photo', await jpeg(), { clientId: randomUUID() }).expect(404);
  });
  test('suggest a date, answer it, then "Did you meet?" once it has passed', async () => {
    const { a, b, roomId } = await matched();
    const at = new Date(Date.now() + 86_400_000).toISOString();
    const m = (await call('post', `/rooms/${roomId}/dates`, a.token, { clientId: randomUUID(), place: 'Chai at Marine Drive', at }).expect(201)).body as Message;
    expect(m).toMatchObject({ kind: 'DATE', date: { place: 'Chai at Marine Drive', status: 'PENDING' } });
    await call('post', `/rooms/${roomId}/dates/${m.id}`, a.token, { accept: true }).expect(403);
    expect((await call('post', `/rooms/${roomId}/dates/${m.id}`, b.token, { accept: true }).expect(200)).body.date.status).toBe('ACCEPTED');
    await call('post', `/rooms/${roomId}/dates/${m.id}`, b.token, { accept: false }).expect(409);
    expect((await call('get', `/rooms/${roomId}/checkins`, a.token).expect(200)).body).toEqual([]);
    await db.message.update({ where: { id: m.id }, data: { meta: { place: 'Chai at Marine Drive', at: new Date(Date.now() - 3 * 3600_000).toISOString(), status: 'ACCEPTED' } } });
    expect((await call('get', `/rooms/${roomId}/checkins`, a.token).expect(200)).body).toHaveLength(1);
    await call('post', `/rooms/${roomId}/checkins/${m.id}`, a.token, { met: true }).expect(204);
    await call('post', `/rooms/${roomId}/checkins/${m.id}`, a.token, { met: true }).expect(409);
    expect((await call('get', `/rooms/${roomId}/checkins`, a.token).expect(200)).body).toEqual([]);
    expect((await call('get', `/rooms/${roomId}/checkins`, b.token).expect(200)).body).toHaveLength(1);
    await call('post', `/rooms/${roomId}/dates`, a.token, { clientId: randomUUID(), place: 'x', at: new Date(Date.now() - 86_400_000).toISOString() }).expect(400);
  });
  test('hidden chats are flagged for that person only', async () => {
    const { a, b, roomId } = await matched();
    await call('patch', `/rooms/${roomId}`, a.token, { hidden: true }).expect(204);
    expect(((await call('get', '/rooms', a.token)).body as RoomSummary[])[0].hidden).toBe(true);
    expect(((await call('get', '/rooms', b.token)).body as RoomSummary[])[0].hidden).toBe(false);
  });
});

describe('private rooms', () => {
  test('invite matches only, accept, close, and still read it', async () => {
    const { a, b } = await matched();
    const stranger = await person({ gender: 'MAN' });
    const { id } = (await call('post', '/rooms/groups', a.token, { name: 'Film club', invite: [] }).expect(201)).body;
    expect((await call('post', `/rooms/${id}/invites`, a.token, { userIds: [stranger.id] }).expect(403)).body.code).toBe('NOT_MATCHED');
    await call('post', `/rooms/${id}/invites`, a.token, { userIds: [b.id] }).expect(204);
    const inv = ((await call('get', '/rooms/groups', b.token).expect(200)).body as GroupsResult).invites;
    expect(inv).toMatchObject([{ roomName: 'Film club', from: { userId: a.id } }]);
    await send(b, id).expect(404);
    await call('post', `/rooms/invites/${inv[0].id}`, b.token, { accept: true }).expect(204);
    await send(b, id, 'Interval or no interval?').expect(201);
    await call('post', `/rooms/${id}/close`, b.token).expect(403);
    await call('post', `/rooms/${id}/close`, a.token).expect(204);
    await send(a, id).expect(404);
    expect((await call('get', `/rooms/${id}/messages`, b.token).expect(200)).body).toHaveLength(1);
    expect(((await call('get', '/rooms/groups', b.token)).body as GroupsResult).rooms[0]).toMatchObject({ name: 'Film club', closedAt: expect.any(String) });
  });
  test('blocking removes the blocked person from your rooms', async () => {
    const { a, b } = await matched();
    const { id } = (await call('post', '/rooms/groups', a.token, { name: 'Ride', invite: [b.id] }).expect(201)).body;
    const inv = ((await call('get', '/rooms/groups', b.token)).body as GroupsResult).invites[0];
    await call('post', `/rooms/invites/${inv.id}`, b.token, { accept: true }).expect(204);
    await call('post', '/blocks', a.token, { userId: b.id }).expect(204);
    await send(b, id).expect(404);
  });
});

describe('duo', () => {
  const team = async (x: U, y: U) => {
    const { code } = (await call('post', '/duos/code', x.token).expect(200)).body;
    await call('post', '/duos/join', y.token, { code }).expect(204);
    return ((await call('get', '/duos', x.token)).body as DuosResult).mine[0].id;
  };
  test('two pairs who like each other get a chat for four', async () => {
    const [w1, w2, m1, m2] = [await person(), await person(), await person({ gender: 'MAN' }), await person({ gender: 'MAN' })];
    const women = await team(w1, w2), men = await team(m1, m2);
    expect((await call('post', '/duos/join', w1.token, { code: 'ZZZZZZ' })).body.code).toBe('CODE_INVALID');
    const seen1 = ((await call('get', '/duos', w1.token)).body as DuosResult).discover;
    expect(seen1.map((d) => d.id)).toEqual([men]);
    expect((await call('post', '/duos/likes', w2.token, { fromDuoId: women, toDuoId: men }).expect(200)).body.matched).toBe(false);
    expect(((await call('get', '/duos', m1.token)).body as DuosResult).discover[0]).toMatchObject({ id: women, likedYou: true });
    const r = (await call('post', '/duos/likes', m2.token, { fromDuoId: men, toDuoId: women }).expect(200)).body;
    expect(r.matched).toBe(true);
    expect(await db.roomMember.count({ where: { roomId: r.roomId } })).toBe(4);
    await send(w1, r.roomId, 'Hello all').expect(201);
    await call('post', '/duos/likes', w1.token, { fromDuoId: men, toDuoId: women }).expect(404);
  });
  test('a duo is shown only when all four fit each other', async () => {
    const [w1, w2, m1, m2] = [await person(), await person({ range: [20, 24] }), await person({ gender: 'MAN', age: 30 }), await person({ gender: 'MAN' })];
    await team(w1, w2); await team(m1, m2);
    expect(((await call('get', '/duos', w1.token)).body as DuosResult).discover).toEqual([]);
  });
});

describe('calls', () => {
  test('only matches can call; ringing, answer, signal relay and history', async () => {
    const { a, b } = await matched();
    const stranger = await person({ gender: 'MAN' });
    expect((await call('post', '/calls', a.token, { userId: stranger.id, video: true }).expect(403)).body.code).toBe('NOT_MATCHED');
    const sb = io(base, { auth: { token: b.token }, transports: ['websocket'] }), sa = io(base, { auth: { token: a.token }, transports: ['websocket'] });
    await Promise.all([sa, sb].map((so) => new Promise<void>((r) => so.on('connect', () => r()))));
    const ringing = new Promise<{ call: CallInfo }>((r) => sb.once('call:incoming', r));
    const c = (await call('post', '/calls', a.token, { userId: b.id, video: true }).expect(201)).body as CallInfo;
    expect((await ringing).call).toMatchObject({ id: c.id, outgoing: false, other: { userId: a.id } });
    expect((await call('post', '/calls', b.token, { userId: a.id, video: false })).body.code).toBe('BUSY');
    await call('post', `/calls/${c.id}/answer`, a.token).expect(403);
    await call('post', `/calls/${c.id}/answer`, b.token).expect(204);
    const got = new Promise<{ data: unknown }>((r) => sb.once('call:signal', r));
    sa.emit('call:signal', { callId: c.id, data: { type: 'offer', sdp: 'x' } });
    expect((await got).data).toEqual({ type: 'offer', sdp: 'x' });
    await call('post', `/calls/${c.id}/end`, b.token).expect(204);
    const h = (await call('get', '/calls', a.token).expect(200)).body as CallInfo[];
    expect(h[0]).toMatchObject({ status: 'ANSWERED', outgoing: true, endedAt: expect.any(String) });
    sa.disconnect(); sb.disconnect();
  });
  test('open for calls shows on the match list', async () => {
    const { a, b } = await matched();
    await call('put', '/me/call-times', b.token, { until: new Date(Date.now() + 3600_000).toISOString() }).expect(200);
    expect(((await call('get', '/rooms', a.token)).body as RoomSummary[])[0].otherCallsUntil).not.toBeNull();
  });
});

describe('plans, boosts and bouquets', () => {
  const buy = async (u: U, sku: string) => {
    const o = (await call('post', '/payments/orders', u.token, { sku }).expect(201)).body as OrderStart;
    expect(o.provider).toBe('TEST');
    return (await call('post', `/payments/orders/${o.orderId}/test`, u.token).expect(200)).body as Me;
  };
  test('buying Standard unlocks likes and paid dealbreakers, and it lapses back to Free', async () => {
    const me = await person();
    const prefs = { interestedIn: ['MAN'], minAge: 20, maxAge: 40, maxDistanceKm: 600, filters: { smoking: { values: ['NO'], dealbreaker: true } } };
    expect((await call('put', '/me/preferences', me.token, prefs).expect(402)).body.code).toBe('PLAN_REQUIRED');
    const after = await buy(me, 'STANDARD_3M');
    expect(after.plan).toBe('STANDARD');
    expect(Date.parse(after.planExpiresAt!)).toBeGreaterThan(Date.now() + 80 * 86_400_000);
    await call('put', '/me/preferences', me.token, prefs).expect(200);
    await db.user.update({ where: { id: me.id }, data: { planExpiresAt: new Date(Date.now() - 1000) } });
    const lapsed = (await call('get', '/me', me.token)).body as Me;
    expect(lapsed.plan).toBe('FREE');
    expect(lapsed.preferences!.filters.smoking).toEqual({ values: ['NO'], dealbreaker: false });
  });
  test('an order is fulfilled once', async () => {
    const me = await person();
    const o = (await call('post', '/payments/orders', me.token, { sku: 'BOOST_5' }).expect(201)).body as OrderStart;
    await Promise.all([1, 2, 3].map(() => call('post', `/payments/orders/${o.orderId}/test`, me.token)));
    expect((await call('get', '/me', me.token)).body.boosts).toBe(5);
    const other = await person();
    await call('post', `/payments/orders/${o.orderId}/test`, other.token).expect(404);
  });
  test('a boost puts you first in Discover for an hour', async () => {
    const me = await person();
    const men = await Promise.all(Array.from({ length: 4 }, () => person({ gender: 'MAN' })));
    const last = men[3];
    await call('post', '/me/boost', last.token).expect(402);
    await buy(last, 'BOOST_5');
    expect((await call('post', '/me/boost', last.token).expect(201)).body.boostUntil).not.toBeNull();
    await call('post', '/me/boost', last.token).expect(409);
    expect((await seen(me))[0]).toBe(last.id);
  });
  test('a bouquet is shown first, even to the free plan, and skips the daily limit', async () => {
    const free = await person(), m1 = await person({ gender: 'MAN' }), m2 = await person({ gender: 'MAN' });
    await like(m1, free).expect(200);
    expect((await call('post', '/likes', m2.token, { toUserId: free.id, targetType: 'PROMPT', targetId: free.promptId, bouquet: true })).body.code).toBe('NO_BOUQUETS');
    await buy(m2, 'BOUQUET_1');
    // Use up m2's daily likes: the bouquet must still go through.
    const others = await Promise.all(Array.from({ length: 10 }, () => person()));
    await db.like.createMany({ data: others.map((o) => ({ fromId: m2.id, toId: o.id, targetType: 'PROMPT' as const, targetId: o.promptId })) });
    await call('post', '/likes', m2.token, { toUserId: free.id, targetType: 'PROMPT', targetId: free.promptId, bouquet: true }).expect(200);
    const r = (await call('get', '/likes/incoming', free.token)).body as IncomingLikes;
    expect(r).toMatchObject({ count: 2, locked: true, likes: [{ bouquet: true, profile: { userId: m2.id } }] });
    expect((await call('get', '/me', m2.token)).body.bouquets).toBe(0);
  });
  test('a bouquet plays its animation once: live, or next time the app opens', async () => {
    const w = await person(), m = await person({ gender: 'MAN' });
    await db.user.update({ where: { id: m.id }, data: { bouquets: 2 } });
    const sw = io(base, { auth: { token: w.token }, transports: ['websocket'] });
    await new Promise<void>((r) => sw.on('connect', () => r()));
    const live = new Promise<BouquetNote>((r) => sw.once('bouquet:new', r));
    await call('post', '/likes', m.token, { toUserId: w.id, targetType: 'PROMPT', targetId: w.promptId, bouquet: true }).expect(200);
    const mName = (await call('get', '/me', m.token)).body.name;
    expect(await live).toMatchObject({ name: mName, gender: 'MAN', likeId: expect.any(String) });
    sw.disconnect();
    // Still waiting until the app says it was shown.
    expect((await call('get', '/likes/bouquets', w.token).expect(200)).body).toMatchObject([{ name: mName, gender: 'MAN' }]);
    await call('post', '/likes/bouquets/seen', w.token).expect(204);
    expect((await call('get', '/likes/bouquets', w.token)).body).toEqual([]);
    // A plain like plays nothing; a bouquet from someone they blocked doesn't either.
    const other = await person({ gender: 'MAN' });
    await like(other, w).expect(200);
    expect((await call('get', '/likes/bouquets', w.token)).body).toEqual([]);
    const later = await person({ gender: 'MAN' });
    await db.user.update({ where: { id: later.id }, data: { bouquets: 1 } });
    await call('post', '/likes', later.token, { toUserId: w.id, targetType: 'PROMPT', targetId: w.promptId, bouquet: true }).expect(200);
    await call('post', '/blocks', w.token, { userId: later.id }).expect(204);
    expect((await call('get', '/likes/bouquets', w.token)).body).toEqual([]);
  });
  test('a week plan, and its free weekly boosts used before bought ones', async () => {
    const me = await person();
    expect((await call('get', '/me', me.token)).body.freeBoostsLeft).toBe(0);
    const m = await buy(me, 'STANDARD_1W');
    expect(m.plan).toBe('STANDARD');
    const days = (Date.parse(m.planExpiresAt!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9); expect(days).toBeLessThan(7.1);
    expect(m.freeBoostsLeft).toBe(2);
    await buy(me, 'BOOST_5');
    for (const left of [1, 0]) {
      const after = (await call('post', '/me/boost', me.token).expect(201)).body as Me;
      expect(after).toMatchObject({ freeBoostsLeft: left, boosts: 5 });
      await db.user.update({ where: { id: me.id }, data: { boostUntil: null } });
    }
    expect(((await call('post', '/me/boost', me.token).expect(201)).body as Me).boosts).toBe(4);
    // A new week gives the free boosts back.
    await db.user.update({ where: { id: me.id }, data: { freeBoostWeek: new Date(Date.now() - 8 * 86_400_000) } });
    expect(((await call('get', '/me', me.token)).body as Me).freeBoostsLeft).toBe(2);
  });
  test('undo brings back the last pass, once a day on Free', async () => {
    const me = await person(), m = await person({ gender: 'MAN' }), n = await person({ gender: 'MAN' });
    await call('post', '/passes', me.token, { userId: m.id }).expect(204);
    expect((await call('post', '/passes/undo', me.token).expect(200)).body.profile.userId).toBe(m.id);
    await call('post', '/passes', me.token, { userId: n.id }).expect(204);
    expect((await call('post', '/passes/undo', me.token).expect(429)).body.code).toBe('UNDO_LIMIT');
    await call('post', '/passes/undo', (await person()).token).expect(404);
  });
});

/** Agrees to the avatar and waits for it (without an OpenAI key the server draws a placeholder). */
async function drawAvatar(u: U) {
  const started = (await call('post', '/talk/avatar', u.token).expect(201)).body as Me;
  expect(started.avatar.status).toBe('PENDING');
  return avatarReady(u);
}
async function avatarReady(u: U) {
  for (let i = 0; i < 50; i++) {
    const m = (await call('get', '/me', u.token)).body as Me;
    if (m.avatar.status === 'READY') return m.avatar.photo!.id;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('avatar never finished');
}

describe('screenshots', () => {
  test('a screenshot of a chat is reported to the others in it, and only by members', async () => {
    const { a, b, roomId } = await matched();
    const sb = io(base, { auth: { token: b.token }, transports: ['websocket'] });
    await new Promise<void>((r) => sb.on('connect', () => r()));
    const shot = new Promise<{ roomId: string | null; name: string }>((r) => sb.once('screenshot', r));
    await call('post', `/rooms/${roomId}/screenshot`, a.token).expect(204);
    const me = (await call('get', '/me', a.token)).body as Me;
    expect(await shot).toEqual({ roomId, callId: null, name: me.name });
    const stranger = await person();
    await call('post', `/rooms/${roomId}/screenshot`, stranger.token).expect(404);
    sb.disconnect();
  });
});

describe('calling area', () => {
  const buy = async (u: U, sku: string) => {
    const o = (await call('post', '/payments/orders', u.token, { sku }).expect(201)).body as OrderStart;
    return (await call('post', `/payments/orders/${o.orderId}/test`, u.token).expect(200)).body as Me;
  };
  test('avatars: drawn with consent, shown instead of photos, deleted on request', async () => {
    const a = await person(), b = await person({ gender: 'MAN' });
    const unapproved = await person();
    await db.photo.updateMany({ where: { userId: unapproved.id }, data: { status: 'PENDING' } });
    expect((await call('post', '/talk/avatar', unapproved.token).expect(409)).body.code).toBe('NO_APPROVED_PHOTO');
    expect(((await call('get', '/me', b.token)).body as Me).avatar).toEqual({ status: 'NONE', photo: null });
    const first = await drawAvatar(b);
    const u = await db.user.findUniqueOrThrow({ where: { id: b.id } });
    expect(u.avatarConsentAt).not.toBeNull();
    expect(existsSync(join(config.UPLOAD_DIR, `${first}.jpg`))).toBe(true);
    // Drawing again replaces it and removes the old file.
    const second = await drawAvatar(b);
    expect(second).not.toBe(first);
    expect(existsSync(join(config.UPLOAD_DIR, `${first}.jpg`))).toBe(false);
    expect((await call('post', '/talk/avatar', b.token).expect(201)).body.avatar.status).toBe('PENDING');
    await avatarReady(b);
    // Three a day.
    await call('post', '/talk/avatar', b.token).expect(429);

    // Calls in the Calling area show the avatar, dating calls the photo.
    await db.user.update({ where: { id: b.id }, data: { kycAt: new Date(), talkAvailable: true } });
    await db.user.update({ where: { id: a.id }, data: { sparks: 10, sparkPaise: 2850 } });
    const talkCall = (await call('post', '/calls', a.token, { userId: b.id, video: false, talk: true }).expect(201)).body as CallInfo;
    const now = (await db.user.findUniqueOrThrow({ where: { id: b.id } })).avatarId;
    expect(talkCall.other.photo!.id).toBe(now);
    expect(talkCall.other.photo!.id).not.toBe(b.photoId);
    await call('post', `/calls/${talkCall.id}/end`, a.token).expect(204);

    // Deleting it withdraws consent and stops calls.
    const gone = (await call('delete', '/talk/avatar', b.token).expect(200)).body as Me;
    expect(gone).toMatchObject({ avatar: { status: 'NONE', photo: null }, talkAvailable: false });
    expect(existsSync(join(config.UPLOAD_DIR, `${now}.jpg`))).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: b.id } })).avatarConsentAt).toBeNull();
    expect(((await call('get', '/talk', a.token)).body as TalkResult).available.map((p) => p.userId)).not.toContain(b.id);
  });
  test('a video call drops to voice, and later minutes cost the voice rate', async () => {
    const a = await person(), b = await person({ gender: 'MAN' });
    await db.user.update({ where: { id: b.id }, data: { kycAt: new Date(), talkAvailable: true, avatarId: randomUUID(), avatarStatus: 'READY' } });
    await db.user.update({ where: { id: a.id }, data: { sparks: 20, sparkPaise: 5700 } });
    const sa = io(base, { auth: { token: a.token }, transports: ['websocket'] }), sb = io(base, { auth: { token: b.token }, transports: ['websocket'] });
    await Promise.all([sa, sb].map((so) => new Promise<void>((r) => so.on('connect', () => r()))));
    const c = (await call('post', '/calls', a.token, { userId: b.id, video: true, talk: true }).expect(201)).body as CallInfo;
    await call('post', `/calls/${c.id}/answer`, b.token).expect(204);
    expect((await db.user.findUniqueOrThrow({ where: { id: a.id } })).sparks).toBe(17);
    const told = Promise.all([sa, sb].map((so) => new Promise<{ callId: string }>((r) => so.once('call:voice', r))));
    const stranger = await person();
    await call('post', `/calls/${c.id}/voice`, stranger.token).expect(404);
    await call('post', `/calls/${c.id}/voice`, b.token).expect(204);
    expect((await told).map((e) => e.callId)).toEqual([c.id, c.id]);
    const row = await db.call.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.video).toBe(false);
    expect(row.videoOffAt).not.toBeNull();
    expect(await app.get(CallsService).chargeMinute(c.id)).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: a.id } })).sparks).toBe(15);
    // Asking again changes nothing.
    await call('post', `/calls/${c.id}/voice`, a.token).expect(204);
    // Screenshots (iPhone) are reported to the other person.
    const shot = new Promise<{ callId: string | null; name: string }>((r) => sb.once('screenshot', r));
    await call('post', `/calls/${c.id}/screenshot`, a.token).expect(204);
    expect(await shot).toMatchObject({ callId: c.id, name: expect.any(String) });
    await call('post', `/calls/${c.id}/end`, a.token).expect(204);
    sa.disconnect(); sb.disconnect();
  });
  /** An answered paid voice call; the caller had 20 Sparks and paid 2 for the first minute. */
  const paidCall = async () => {
    const a = await person(), b = await person({ gender: 'MAN' });
    await db.user.update({ where: { id: b.id }, data: { kycAt: new Date(), talkAvailable: true, avatarId: randomUUID(), avatarStatus: 'READY' } });
    await db.user.update({ where: { id: a.id }, data: { sparks: 20, sparkPaise: 5700 } });
    const c = (await call('post', '/calls', a.token, { userId: b.id, video: false, talk: true }).expect(201)).body as CallInfo;
    await call('post', `/calls/${c.id}/answer`, b.token).expect(204);
    return { a, b, id: c.id, sparks: async () => (await db.user.findUniqueOrThrow({ where: { id: a.id } })).sparks };
  };
  const ago = (s: number) => new Date(Date.now() - s * 1000);
  test('after a restart, connected calls are charged again, once, and only for the minute that starts', async () => {
    const { a, b, id, sparks } = await paidCall(), calls = app.get(CallsService);
    expect(await sparks()).toBe(18);
    // Paid for the current minute: a sweep leaves it alone.
    await calls.sweep();
    expect(await sparks()).toBe(18);
    // The server was down for five minutes, and one app has said the call is still on.
    await db.call.update({ where: { id }, data: { paidUntil: ago(300), answeredAt: ago(360) } });
    await call('post', `/calls/${id}/alive`, b.token).expect(204);
    // Two servers sweeping at once charge it once.
    await Promise.all([calls.sweep(), calls.sweep(), calls.nextMinute(id)]);
    expect(await sparks()).toBe(16);
    const row = await db.call.findUniqueOrThrow({ where: { id } });
    expect(row.endedAt).toBeNull();
    expect(+row.paidUntil!).toBeGreaterThan(Date.now() + 50_000);
    await call('post', `/calls/${id}/alive`, (await person()).token).expect(404);
    await call('post', `/calls/${id}/end`, a.token).expect(204);
    // An app that missed the end is told when it next reports.
    expect((await call('post', `/calls/${id}/alive`, b.token).expect(409)).body.code).toBe('CALL_ENDED');
  });
  test('a paid call that never connected, or that both apps left, is ended and not charged again', async () => {
    const never = await paidCall(), calls = app.get(CallsService);
    expect(await calls.nextMinute(never.id)).toBe(false);
    expect(await never.sparks()).toBe(18);
    expect(await db.call.findUniqueOrThrow({ where: { id: never.id } })).toMatchObject({ status: 'ANSWERED', sparks: 2, endedAt: expect.any(Date) });

    const left = await paidCall(), last = ago(200);
    await db.call.update({ where: { id: left.id }, data: { paidUntil: ago(150), aliveAt: last } });
    await calls.sweep();
    expect(await left.sparks()).toBe(18);
    // It ended when it was last heard of, not when it was noticed.
    expect((await db.call.findUniqueOrThrow({ where: { id: left.id } })).endedAt).toEqual(last);
  });
  test('after a restart, a ring nobody answered becomes a missed call', async () => {
    const { a, b } = await matched();
    const c = (await call('post', '/calls', a.token, { userId: b.id, video: false }).expect(201)).body as CallInfo;
    await app.get(CallsService).sweep();
    expect((await db.call.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('RINGING');
    await db.call.update({ where: { id: c.id }, data: { createdAt: ago(120) } });
    await app.get(CallsService).sweep();
    expect(await db.call.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: 'MISSED', endedAt: expect.any(Date) });
  });
  test('opt in to be called; paid calls need Sparks and no match, and are charged per started minute', async () => {
    const a = await person(), b = await person({ gender: 'MAN' }), c = await person();
    const start = (u: U, to: U) => call('post', '/calls', u.token, { userId: to.id, video: false, talk: true });
    expect((await start(a, b).expect(404)).body.code).toBe('NOT_AVAILABLE');
    await call('post', '/talk/chats', a.token, { userId: b.id }).expect(404);
    expect((await call('put', '/talk/availability', b.token, { available: true }).expect(403)).body.code).toBe('KYC_REQUIRED');
    await db.user.update({ where: { id: b.id }, data: { kycAt: new Date() } });
    expect((await call('put', '/talk/availability', b.token, { available: true }).expect(403)).body.code).toBe('AVATAR_REQUIRED');
    const avatarId = await drawAvatar(b);
    expect(((await call('put', '/talk/availability', b.token, { available: true }).expect(200)).body as Me).talkAvailable).toBe(true);
    const list = (await call('get', '/talk', a.token).expect(200)).body as TalkResult;
    expect(list.available.map((p) => p.userId)).toContain(b.id);
    // Only the avatar is shown here, never a photo.
    expect(list.available.find((p) => p.userId === b.id)!.photo!.id).toBe(avatarId);
    expect(list.available.map((p) => p.userId)).not.toContain(a.id);
    expect((await start(a, b).expect(402)).body.code).toBe('NO_SPARKS');
    expect((await buy(a, 'SPARKS_399')).sparks).toBe(140);
    // A chat needs no match and stays out of the dating Chats list.
    const chat = (await call('post', '/talk/chats', a.token, { userId: b.id }).expect(201)).body as { id: string };
    expect((await call('post', '/talk/chats', a.token, { userId: b.id }).expect(201)).body.id).toBe(chat.id);
    await send(a, chat.id, 'Hi').expect(201);
    expect(((await call('get', '/talk', b.token)).body as TalkResult).chats[0]).toMatchObject({ id: chat.id, unread: 1, other: { userId: a.id } });
    expect((await call('get', '/rooms', b.token)).body).toEqual([]);
    // Dating calls still need a match.
    expect((await call('post', '/calls', a.token, { userId: b.id, video: false }).expect(403)).body.code).toBe('NOT_MATCHED');

    const cl = (await start(a, b).expect(201)).body as CallInfo;
    expect(cl.talk).toBe(true);
    // Ringing is free; the first minute is paid the moment it is answered.
    expect(((await call('get', '/me', a.token)).body as Me).sparks).toBe(140);
    await call('post', `/calls/${cl.id}/answer`, b.token).expect(204);
    expect(((await call('get', '/me', a.token)).body as Me).sparks).toBe(138);
    // The minute timer, run now: the second minute.
    expect(await app.get(CallsService).chargeMinute(cl.id)).toBe(true);
    await call('post', `/calls/${cl.id}/end`, a.token).expect(204);
    expect(await app.get(CallsService).chargeMinute(cl.id)).toBe(false); // ended: nothing more
    expect(((await call('get', '/me', a.token)).body as Me).sparks).toBe(136);
    // ₹399 for 140 Sparks: 2 Sparks are worth ₹5.70, shared 20% / 20% / 20% / 40%.
    expect(await db.call.findUniqueOrThrow({ where: { id: cl.id } })).toMatchObject({
      sparks: 4, valuePaise: 1140, earnerPaise: 228, platformPaise: 228, runningPaise: 228, profitPaise: 456,
    });
    expect(((await call('get', '/me', b.token)).body as Me).earningsPaise).toBe(228);
    const h = (await call('get', '/calls?talk=1', a.token).expect(200)).body as CallInfo[];
    expect(h[0]).toMatchObject({ id: cl.id, talk: true, sparks: 4, earnedPaise: 0 });
    expect(((await call('get', '/calls?talk=1', b.token)).body as CallInfo[])[0]).toMatchObject({ id: cl.id, earnedPaise: 228 });
    expect(((await call('get', '/calls', a.token)).body as CallInfo[]).map((x) => x.id)).not.toContain(cl.id);

    // Video costs 3 Sparks a minute; the call ends when the next minute can't be paid.
    await db.user.update({ where: { id: a.id }, data: { sparks: 2, sparkPaise: 570 } });
    expect((await call('post', '/calls', a.token, { userId: b.id, video: true, talk: true }).expect(402)).body.code).toBe('NO_SPARKS');
    await db.user.update({ where: { id: a.id }, data: { sparks: 5, sparkPaise: 1425 } });
    const c2 = (await call('post', '/calls', a.token, { userId: b.id, video: true, talk: true }).expect(201)).body as CallInfo;
    await call('post', `/calls/${c2.id}/answer`, b.token).expect(204);
    expect(await app.get(CallsService).chargeMinute(c2.id)).toBe(false);
    const done = await db.call.findUniqueOrThrow({ where: { id: c2.id } });
    expect(done).toMatchObject({ sparks: 3, valuePaise: 855, earnerPaise: 171 });
    expect(done.endedAt).not.toBeNull();
    expect(await db.user.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ sparks: 2, sparkPaise: 570 });

    // Switching off stops new calls; blocking closes the chat.
    await call('put', '/talk/availability', b.token, { available: false }).expect(200);
    await db.user.update({ where: { id: a.id }, data: { sparks: 10 } });
    expect((await start(a, b).expect(404)).body.code).toBe('NOT_AVAILABLE');
    await call('put', '/talk/availability', b.token, { available: true }).expect(200);
    await call('post', '/blocks', b.token, { userId: a.id }).expect(204);
    expect(((await call('get', '/talk', a.token)).body as TalkResult)).toMatchObject({ chats: [] });
    expect(((await call('get', '/talk', a.token)).body as TalkResult).available.map((p) => p.userId)).not.toContain(b.id);
    expect((await start(a, b).expect(404)).body.code).toBe('NOT_AVAILABLE');
    expect((await call('get', '/talk', c.token)).status).toBe(200);
  });
});

describe('earnings', () => {
  test('totals count every payout, not only the ones listed', async () => {
    const u = await person();
    await db.payout.createMany({ data: Array.from({ length: 35 }, () => ({ userId: u.id, amountPaise: 10_000, tdsYear: '2026-27', upiId: 'a@okaxis', status: 'PAID' as const })) });
    await db.payout.createMany({ data: [{ userId: u.id, amountPaise: 700, tdsYear: '2026-27', upiId: 'a@okaxis', status: 'SENDING' }, { userId: u.id, amountPaise: 50, tdsYear: '2026-27', upiId: 'a@okaxis', status: 'FAILED' }] });
    const e = (await call('get', '/talk/earnings', u.token).expect(200)).body as Earnings;
    expect(e).toMatchObject({ paidPaise: 350_000, requestedPaise: 700 });
    expect(e.payouts).toHaveLength(30);
  });
  test('people withdraw what they earned by UPI, from ₹100, one request at a time', async () => {
    const u = await person();
    await db.user.update({ where: { id: u.id }, data: { earningsPaise: 9999, kycAt: new Date() } });
    expect((await call('post', '/talk/payouts', u.token, { upiId: 'meera@okaxis' }).expect(400)).body.code).toBe('PAYOUT_TOO_SMALL');
    await db.user.update({ where: { id: u.id }, data: { earningsPaise: 25050 } });
    await call('post', '/talk/payouts', u.token, { upiId: 'not a upi id' }).expect(400);
    const e = (await call('post', '/talk/payouts', u.token, { upiId: 'meera@okaxis' }).expect(201)).body as Earnings;
    expect(e).toMatchObject({ availablePaise: 0, requestedPaise: 25050, payouts: [{ amountPaise: 25050, upiId: 'meera@okaxis', status: 'REQUESTED' }] });
    expect(((await call('get', '/me', u.token)).body as Me).earningsPaise).toBe(0);
    await db.user.update({ where: { id: u.id }, data: { earningsPaise: 20000 } });
    expect((await call('post', '/talk/payouts', u.token, { upiId: 'meera@okaxis' }).expect(409)).body.code).toBe('PAYOUT_OPEN');
    expect(((await call('get', '/talk/earnings', u.token).expect(200)).body as Earnings).availablePaise).toBe(20000);
  });
});

describe('razorpay', () => {
  const KEY = 'rzp_test_key', SECRET = 'rzp_test_secret', HOOK = 'rzp_hook_secret';
  const saved = { ...config };
  const sign = (secret: string, v: string | Buffer) => createHmac('sha256', secret).update(v).digest('hex');
  let made: { amount: number; currency: string; receipt: string; auth: string }[] = [];
  beforeAll(() => {
    Object.assign(config, { RAZORPAY_KEY_ID: KEY, RAZORPAY_KEY_SECRET: SECRET, RAZORPAY_WEBHOOK_SECRET: HOOK });
    const real = globalThis.fetch;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (!String(url).startsWith('https://api.razorpay.com/')) return real(url, init);
      const b = JSON.parse(String(init?.body)) as { amount: number; currency: string; receipt: string };
      made.push({ ...b, auth: String((init?.headers as Record<string, string>).Authorization) });
      return new Response(JSON.stringify({ id: `order_${randomUUID().slice(0, 8)}`, amount: b.amount }), { status: 200 });
    });
  });
  afterAll(() => { Object.assign(config, saved); jest.restoreAllMocks(); });
  beforeEach(() => { made = []; });
  const order = async (u: U, sku: string) => (await call('post', '/payments/orders', u.token, { sku }).expect(201)).body as OrderStart;
  const result = (o: OrderStart, paymentId = `pay_${randomUUID().slice(0, 8)}`) => ({
    razorpay_order_id: o.razorpay!.orderId, razorpay_payment_id: paymentId, razorpay_signature: sign(SECRET, `${o.razorpay!.orderId}|${paymentId}`),
  });
  const hook = (body: object, secret = HOOK) => {
    const raw = JSON.stringify(body);
    return request(app.getHttpServer()).post(`${api}/payments/razorpay/webhook`).set('content-type', 'application/json').set('x-razorpay-signature', sign(secret, raw)).send(raw);
  };
  const captured = (o: OrderStart, amount: number) => ({ event: 'payment.captured', payload: { payment: { entity: { id: `pay_${randomUUID().slice(0, 8)}`, order_id: o.razorpay!.orderId, amount, currency: 'INR', status: 'captured' } } } });
  const sparks = async (u: U) => ((await call('get', '/me', u.token)).body as Me).sparks;

  test('orders are made on Razorpay for the server price, and only a valid signature grants them, once', async () => {
    const u = await person();
    const o = await order(u, 'SPARKS_399');
    expect(o).toMatchObject({ provider: 'RAZORPAY', amountInr: 399, razorpay: { keyId: KEY } });
    expect(made).toEqual([{ amount: 39900, currency: 'INR', receipt: o.orderId, auth: `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString('base64')}` }]);
    // No test checkout while Razorpay is on.
    await call('post', `/payments/orders/${o.orderId}/test`, u.token).expect(404);
    const good = result(o);
    expect((await call('post', `/payments/orders/${o.orderId}/razorpay`, u.token, { ...good, razorpay_signature: sign('wrong', 'x') }).expect(400)).body.code).toBe('PAYMENT_INVALID');
    expect((await call('get', `/payments/orders/${o.orderId}`, u.token).expect(200)).body).toMatchObject({ status: 'CREATED' });
    expect(((await call('post', `/payments/orders/${o.orderId}/razorpay`, u.token, good).expect(200)).body as Me).sparks).toBe(140);
    await call('post', `/payments/orders/${o.orderId}/razorpay`, u.token, good).expect(200);
    expect(await sparks(u)).toBe(140);
    expect((await call('get', `/payments/orders/${o.orderId}`, u.token).expect(200)).body).toMatchObject({ status: 'PAID' });
    // Someone else's order is not found.
    const other = await person();
    await call('get', `/payments/orders/${o.orderId}`, other.token).expect(404);
    await call('post', `/payments/orders/${o.orderId}/razorpay`, other.token, good).expect(404);
  });

  test('the webhook grants payments the app never reported, checks signature and amount, and never twice', async () => {
    const u = await person();
    const o = await order(u, 'PREMIUM_1M');
    await hook(captured(o, 44900), 'not-the-secret').expect(400);
    await hook(captured(o, 100)).expect(200); // wrong amount: acknowledged, not granted
    expect(((await call('get', '/me', u.token)).body as Me).plan).toBe('FREE');
    const ev = captured(o, 44900);
    await hook(ev).expect(200);
    await hook({ ...ev, event: 'order.paid' }).expect(200);
    const me = (await call('get', '/me', u.token)).body as Me;
    expect(me.plan).toBe('PREMIUM');
    const days = (Date.parse(me.planExpiresAt!) - Date.now()) / 86400_000;
    expect(days).toBeGreaterThan(27); expect(days).toBeLessThan(32);
    // Unknown orders and other events are acknowledged so Razorpay stops retrying.
    await hook({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_unknown', amount: 100, currency: 'INR' } } } }).expect(200);
    await hook({ event: 'refund.created' }).expect(200);
  });

  test('the phone checkout page needs its signed link and an app return link, and completes the order', async () => {
    const u = await person();
    const o = await order(u, 'SPARKS_699');
    const path = o.razorpay!.checkoutPath, ret = encodeURIComponent('datingapp://paid');
    const page = await request(app.getHttpServer()).get(`${path}&r=${ret}`).expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.headers['content-security-policy']).toMatch(/script-src 'nonce-[^']+' https:\/\/\*\.razorpay\.com/);
    expect(page.text).toContain(o.razorpay!.orderId);
    expect(page.text).toContain('260 Sparks');
    expect(page.text).not.toContain(SECRET);
    await request(app.getHttpServer()).get(`${path}&r=${encodeURIComponent('https://evil.example/')}`).expect(400);
    await request(app.getHttpServer()).get(`${path.replace(/sig=[0-9a-f]+/, 'sig=00')}&r=${ret}`).expect(403);
    const complete = `${api}/payments/checkout/${o.orderId}/complete?${path.split('?')[1]}`;
    await request(app.getHttpServer()).post(complete).send({ ...result(o), razorpay_signature: 'bad' }).expect(400);
    await request(app.getHttpServer()).post(complete).send(result(o)).expect(204);
    expect(await sparks(u)).toBe(260);
    // The link only works for its own order.
    const o2 = await order(u, 'SPARKS_399');
    await request(app.getHttpServer()).post(`${api}/payments/checkout/${o2.orderId}/complete?${path.split('?')[1]}`).send(result(o2)).expect(403);
  });
});
