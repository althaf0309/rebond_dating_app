import { constants, createHmac, generateKeyPairSync, privateDecrypt, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DISTRICTS, hasContactInfo } from '@app/shared';
import type { AdminCalls, AdminOrders, AdminOverview, AdminSettings, AdminSubscriptions, AdminUsers, StaffMember, StaffSecret, AdminPayouts, AdminRevenue, AdminTds, Earnings, DiscoverResult, KycTask, Me, PersonDetail, PhotoTask, ReportDetail, ReportSummary, VerificationTask } from '@app/shared';
import Redis from 'ioredis';
import sharp from 'sharp';
import request from 'supertest';
import { currentStep, hashPassword, totp } from '../src/admin/admin-auth';
import { AppModule } from '../src/app.module';
import { AccessService } from '../src/auth/access.service';
import { CallsService } from '../src/calls/calls.service';
import { PrismaService } from '../src/common';
import { setup } from '../src/setup';
import { config } from '../src/config';
import { PayoutsService } from '../src/payouts/payouts.service';
import { dueDate, financialYear, isYear, quarterOf, quarterRange } from '../src/tds/tds';
import { panHash, sealPan } from '../src/kyc/pan';

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // RFC 6238 test key "12345678901234567890"
let app: NestExpressApplication, db: PrismaService, access: AccessService, redis: Redis, passwordHash: string;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = setup(mod.createNestApplication<NestExpressApplication>({ logger: ['error'], rawBody: true }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService); access = app.get(AccessService); redis = new Redis(process.env.REDIS_URL!);
  passwordHash = await hashPassword('correct horse');
});
beforeEach(async () => {
  await redis.flushdb();
  await db.$executeRawUnsafe('TRUNCATE users, otp_requests, likes, passes, matches, rooms, blocks, reports, admin_users, audit_logs, payouts, orders, prices CASCADE');
});
afterAll(async () => { await redis.quit(); await app.close(); });

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Auth { token?: string; cookie?: string }
const call = (method: Method, path: string, auth: Auth = {}, body?: object) => {
  const r = request(app.getHttpServer())[method](`/api/v1${path}`);
  if (auth.token) r.set('Authorization', `Bearer ${auth.token}`);
  if (auth.cookie) r.set('Cookie', auth.cookie);
  return body ? r.send(body) : r;
};
const jpeg = () => sharp({ create: { width: 40, height: 60, channels: 3, background: '#8B5CF6' } }).jpeg().toBuffer();
const upload = async (path: string, auth: Auth, file?: Buffer) =>
  request(app.getHttpServer()).post(`/api/v1${path}`).set('Authorization', `Bearer ${auth.token}`).attach('photo', file ?? (await jpeg()), 'a.jpg');

async function admin(role: 'OWNER' | 'ADMIN' | 'MODERATOR' = 'MODERATOR'): Promise<Auth & { id: string }> {
  const email = `${randomUUID()}@test.local`;
  const { id } = await db.adminUser.create({ data: { email, name: role, role, passwordHash, totpSecret: SECRET } });
  const res = await call('post', '/admin/login', {}, { email, password: 'correct horse', code: totp(SECRET, currentStep()) }).expect(200);
  return { id, cookie: String(res.headers['set-cookie'][0]).split(';')[0] };
}
let n = 0;
async function person(gender: 'MAN' | 'WOMAN', photo: 'APPROVED' | 'PENDING' = 'APPROVED') {
  const d = DISTRICTS[0], phone = `+9191000${String(++n).padStart(5, '0')}`;
  const user = await db.user.create({
    data: {
      phone,
      profile: { create: { name: `Q${n}`, gender, dateOfBirth: new Date('1998-01-01'), districtId: d.id, intention: 'LONG_TERM', languages: ['ml'] } },
      preferences: { create: { interestedIn: [gender === 'MAN' ? 'WOMAN' : 'MAN'], minAge: 18, maxAge: 60, maxDistanceKm: 600 } },
      photos: { create: { position: 0, status: photo } }, prompts: { create: { promptId: 'get_along', answer: 'you laugh', position: 0 } },
      sessions: { create: { refreshHash: randomUUID(), expiresAt: new Date(Date.now() + 1e8) } },
    }, include: { sessions: true, photos: true, prompts: true },
  });
  await db.$executeRaw`UPDATE profiles SET location = ST_SetSRID(ST_MakePoint(${d.lng}::float8, ${d.lat}::float8), 4326)::geography WHERE user_id = ${user.id}::uuid`;
  return { id: user.id, phone, photoId: user.photos[0].id, promptId: user.prompts[0].id, token: await access.sign({ userId: user.id, sessionId: user.sessions[0].id }) };
}
type P = Awaited<ReturnType<typeof person>>;
const like = (a: P, b: P, comment?: string) => call('post', '/likes', a, { toUserId: b.id, targetType: 'PROMPT', targetId: b.promptId, ...(comment && { comment }) });
const discover = async (p: P) => ((await call('get', '/discover', p).expect(200)).body as DiscoverResult).profiles;
const me = async (p: P) => (await call('get', '/me', p).expect(200)).body as Me;
async function matched() {
  const a = await person('WOMAN'), b = await person('MAN');
  await like(a, b).expect(200);
  return { a, b, roomId: (await like(b, a).expect(200)).body.roomId as string };
}

describe('admin access', () => {
  test('codes match the RFC 6238 test vector', () => {
    expect(totp(SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totp(SECRET, Math.floor(1111111109 / 30))).toBe('081804');
  });
  test('needs the right password and a code that has not been used', async () => {
    const email = 'mod@test.local', password = 'correct horse', code = totp(SECRET, currentStep());
    await db.adminUser.create({ data: { email, name: 'M', role: 'MODERATOR', passwordHash, totpSecret: SECRET } });
    const bad = code === '000000' ? '111111' : '000000';
    await call('post', '/admin/login', {}, { email, password: 'wrong', code }).expect(401);
    await call('post', '/admin/login', {}, { email, password, code: bad }).expect(401);
    await call('post', '/admin/login', {}, { email: 'nobody@test.local', password, code }).expect(401);
    await call('post', '/admin/login', {}, { email, password, code }).expect(200);
    await call('post', '/admin/login', {}, { email, password, code }).expect(401);
  });
  test('every admin route refuses visitors and signed-in app users', async () => {
    const u = await person('WOMAN'), id = randomUUID();
    const routes: [Method, string][] = [
      ['get', 'me'], ['get', 'counts'], ['get', 'photos'], ['post', `photos/${id}`], ['get', 'verifications'], ['post', `verifications/${id}`], ['get', 'reports'],
      ['get', `reports/${id}`], ['post', `reports/${id}`], ['post', 'people/find'], ['get', `people/${id}`], ['post', `people/${id}/ban`], ['get', 'audit'], ['post', 'logout'],
    ];
    for (const [m, r] of routes) for (const auth of [{}, u]) expect([r, (await call(m, `/admin/${r}`, auth)).status]).toEqual([r, 401]);
  });
  test('moderators cannot read the audit log, look up phones or lift bans', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), u = await person('MAN');
    await call('get', '/admin/audit', mod).expect(403);
    await call('post', '/admin/people/find', mod, { phone: u.phone }).expect(403);
    await call('post', `/admin/people/${u.id}/ban`, mod, { banned: true, note: 'spam' }).expect(204);
    await call('post', `/admin/people/${u.id}/ban`, mod, { banned: false, note: 'oops' }).expect(403);
    await call('get', '/me', u).expect(401);
    expect((await call('post', '/admin/people/find', boss, { phone: u.phone }).expect(200)).body.userId).toBe(u.id);
    await call('post', `/admin/people/${u.id}/ban`, boss, { banned: false, note: 'appeal upheld' }).expect(204);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).status).toBe('ACTIVE');
    const log = (await call('get', '/admin/audit', boss).expect(200)).body as { action: string }[];
    expect(log.map((e) => e.action)).toEqual(['BAN_LIFTED', 'PHONE_LOOKUP', 'USER_BANNED']);
  });
  test('sign-out ends the session', async () => {
    const mod = await admin();
    await call('get', '/admin/me', mod).expect(200);
    await call('post', '/admin/logout', mod).expect(204);
    await call('get', '/admin/me', mod).expect(401);
  });
});

describe('photo moderation', () => {
  test('nobody sees a photo, or a person with no approved photo, until it is approved', async () => {
    const mod = await admin(), her = await person('WOMAN'), him = await person('MAN', 'PENDING');
    expect(await discover(her)).toEqual([]);
    const queue = (await call('get', '/admin/photos', mod).expect(200)).body as PhotoTask[];
    expect(queue.map((t) => t.id)).toEqual([him.photoId]);
    await call('post', `/admin/photos/${him.photoId}`, mod, { approve: true }).expect(204);
    await call('post', `/admin/photos/${him.photoId}`, mod, { approve: true }).expect(409);
    await upload('/me/photos', him);
    const [seen] = await discover(her);
    expect(seen.photos.map((p) => p.id)).toEqual([him.photoId]);
    const second = (await me(him)).photos[1];
    expect(second.status).toBe('PENDING');
    await call('post', '/likes', her, { toUserId: him.id, targetType: 'PHOTO', targetId: second.id }).expect(409);
  });
  test('a rejected photo shows its reason and can be removed; the last good one cannot', async () => {
    const mod = await admin(), her = await person('WOMAN');
    await upload('/me/photos', her);
    const second = (await me(her)).photos[1];
    await call('post', `/admin/photos/${second.id}`, mod, { approve: false }).expect(400);
    await call('post', `/admin/photos/${second.id}`, mod, { approve: false, reason: 'NO_FACE' }).expect(204);
    expect((await me(her)).photos[1]).toMatchObject({ status: 'REJECTED', rejectReason: 'NO_FACE' });
    await call('delete', `/me/photos/${her.photoId}`, her).expect(409);
    await call('delete', `/me/photos/${second.id}`, her).expect(200);
  });
});

describe('selfie verification', () => {
  const start = async (p: P) => (await call('post', '/me/verification', p).expect(201)).body as { id: string; pose: string };
  const file = (id: string) => join(process.env.UPLOAD_DIR!, `${id}.jpg`);

  test('approval adds the badge, and the selfie is deleted', async () => {
    const mod = await admin(), her = await person('WOMAN'), him = await person('MAN'), v = await start(her);
    expect((await upload(`/me/verification/${v.id}/selfie`, him)).status).toBe(409);
    expect((await upload(`/me/verification/${v.id}/selfie`, her)).body.verification.status).toBe('PENDING');
    await call('post', '/me/verification', her).expect(409);
    const [task] = (await call('get', '/admin/verifications', mod).expect(200)).body as VerificationTask[];
    expect(task).toMatchObject({ id: v.id, pose: v.pose, person: { userId: her.id } });
    expect(existsSync(file(v.id))).toBe(true);
    await call('post', `/admin/verifications/${v.id}`, mod, { approve: true }).expect(204);
    expect(existsSync(file(v.id))).toBe(false);
    expect((await discover(him))[0]).toMatchObject({ userId: her.id, verified: true });
    await call('post', '/me/verification', her).expect(409);
  });
  test('rejection gives a reason and allows another try; old poses expire', async () => {
    const mod = await admin(), her = await person('WOMAN'), v = await start(her);
    expect((await upload(`/me/verification/${v.id}/selfie`, her, Buffer.from('nope'))).status).toBe(400);
    expect((await upload(`/me/verification/${v.id}/selfie`, her)).status).toBe(201);
    await call('post', `/admin/verifications/${v.id}`, mod, { approve: false, reason: 'UNCLEAR' }).expect(204);
    expect(await me(her)).toMatchObject({ verified: false, verification: { status: 'REJECTED', rejectReason: 'UNCLEAR' } });
    const again = await start(her);
    await db.verification.update({ where: { id: again.id }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await upload(`/me/verification/${again.id}/selfie`, her)).body.code).toBe('POSE_EXPIRED');
  });
  test('deleting the account deletes a waiting selfie', async () => {
    const her = await person('WOMAN'), v = await start(her);
    await upload(`/me/verification/${v.id}/selfie`, her);
    await call('delete', '/account', her).expect(204);
    expect(existsSync(file(v.id))).toBe(false);
    expect(await db.verification.count()).toBe(0);
  });
});

describe('reports', () => {
  test('a ban from a report settles all reports, signs the person out and closes their chats', async () => {
    const mod = await admin(), { a, b, roomId } = await matched(), c = await person('WOMAN');
    await call('post', `/rooms/${roomId}/messages`, b, { clientId: randomUUID(), body: 'send me money' }).expect(201);
    await call('post', '/reports', a, { userId: b.id, reason: 'FAKE', alsoBlock: false }).expect(204);
    await call('post', '/reports', c, { userId: b.id, reason: 'UNDERAGE', alsoBlock: false }).expect(204);
    const list = (await call('get', '/admin/reports', mod).expect(200)).body as ReportSummary[];
    expect(list.map((r) => [r.reason, r.openAgainst])).toEqual([['UNDERAGE', 2], ['FAKE', 2]]);
    const detail = (await call('get', `/admin/reports/${list[1].id}`, mod).expect(200)).body as ReportDetail;
    expect(detail.evidence.messages.map((m) => m.body)).toEqual(['send me money']);
    await call('post', `/admin/reports/${list[1].id}`, mod, { action: 'BAN', note: 'Romance scam' }).expect(204);
    await call('post', `/admin/reports/${list[1].id}`, mod, { action: 'DISMISS', note: 'x' }).expect(409);
    expect(await db.report.count({ where: { status: 'OPEN' } })).toBe(0);
    await call('get', '/me', b).expect(401);
    expect((await call('get', '/rooms', a)).body).toEqual([]);
    await call('post', '/auth/otp/request', {}, { phone: b.phone }).expect(200).then(({ body }) =>
      call('post', '/auth/otp/verify', {}, { phone: b.phone, code: body.devCode }).expect(403));
    const p = (await call('get', `/admin/people/${b.id}`, mod).expect(200)).body as PersonDetail;
    expect(p).toMatchObject({ status: 'BANNED', phoneHint: `ending ${b.phone.slice(-4)}` });
    expect(JSON.stringify(p)).not.toContain(b.phone);
    expect((await db.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((x) => x.action)).toEqual(['REPORT_VIEWED', 'USER_BANNED', 'PROFILE_VIEWED']);
  });
  test('a ban ends their calls, so nothing more is charged or earned', async () => {
    const mod = await admin(), caller = await person('WOMAN'), host = await person('MAN');
    await db.user.update({ where: { id: host.id }, data: { kycAt: new Date(), talkAvailable: true, avatarId: randomUUID(), avatarStatus: 'READY' } });
    await db.user.update({ where: { id: caller.id }, data: { sparks: 20, sparkPaise: 5700 } });
    const { id } = (await call('post', '/calls', caller, { userId: host.id, video: false, talk: true }).expect(201)).body as { id: string };
    await call('post', `/calls/${id}/answer`, host).expect(204);
    const earned = (await me(host)).earningsPaise;
    expect(earned).toBeGreaterThan(0);
    await call('post', `/admin/people/${host.id}/ban`, mod, { banned: true, note: 'spam' }).expect(204);
    expect(await db.call.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'ANSWERED', endedAt: expect.any(Date) });
    expect(await app.get(CallsService).chargeMinute(id)).toBe(false);
    expect((await me(caller)).sparks).toBe(18);
    expect((await db.user.findUniqueOrThrow({ where: { id: host.id } })).earningsPaise).toBe(earned);
    // The caller is free to call someone else, and hears that this call is over.
    expect((await call('post', `/calls/${id}/alive`, caller).expect(409)).body.code).toBe('CALL_ENDED');
  });
  test('a ban or a deletion takes the person out of private rooms, which stay open for the others', async () => {
    const mod = await admin(), { a, b, roomId } = await matched(), c = await person('MAN'), d = await person('MAN');
    const room = (ownerId: string, ids: string[]) => db.room.create({ data: { type: 'GROUP', name: 'Film club', ownerId, members: { create: ids.map((userId) => ({ userId })) } } });
    const joined = await room(a.id, [a.id, b.id, c.id]), owned = await room(b.id, [b.id, a.id, c.id]), alone = await room(b.id, [b.id]);
    await db.roomInvite.create({ data: { roomId: owned.id, fromId: b.id, toId: d.id } });
    const say = (id: string) => call('post', `/rooms/${id}/messages`, a, { clientId: randomUUID(), body: 'Still here' });
    const now = (id: string) => db.room.findUniqueOrThrow({ where: { id }, include: { members: true } });
    await call('post', `/admin/people/${b.id}/ban`, mod, { banned: true, note: 'spam' }).expect(204);
    await say(joined.id).expect(201);
    await say(owned.id).expect(201);
    await say(roomId).expect(404); // the chat between the two still closes
    expect((await now(joined.id)).members.map((m) => m.userId).sort()).toEqual([a.id, c.id].sort());
    const next = await now(owned.id);
    expect(next.closedAt).toBeNull();
    expect([a.id, c.id]).toContain(next.ownerId);
    expect((await now(alone.id)).closedAt).not.toBeNull();
    expect(await db.roomInvite.count({ where: { fromId: b.id } })).toBe(0);
    // Deleting the account does the same, and an owned room gets a new owner.
    await db.room.update({ where: { id: owned.id }, data: { ownerId: c.id } });
    await call('delete', '/account', c).expect(204);
    expect(await now(owned.id)).toMatchObject({ closedAt: null, ownerId: a.id });
    await say(owned.id).expect(201);
  });
  test('dismissing leaves the person alone', async () => {
    const mod = await admin(), { a, b } = await matched();
    await call('post', '/reports', a, { userId: b.id, reason: 'OTHER', alsoBlock: false }).expect(204);
    const [r] = (await call('get', '/admin/reports', mod)).body as ReportSummary[];
    await call('post', `/admin/reports/${r.id}`, mod, { action: 'DISMISS', note: 'No rule broken' }).expect(204);
    await call('get', '/me', b).expect(200);
  });
});

describe('contact details in public text', () => {
  test.each(['call 98765 43210', '+91-9876543210', '9.8.7.6.5.4.3.2.1.0', 'www.me.com', 'see mysite.in', 'me@okaxis', 'follow @anu.k', 'insta: anu_k', 'WhatsApp id - anu9'])(
    'blocks "%s"', (t) => expect(hasContactInfo(t)).toBe(true));
  test.each(['Born in 1998, moved in 2021', 'I love Instagram memes', 'Tea at 5.30. Then a movie', 'Ran 10 km in 58 minutes', 'ചായ എപ്പോഴും', 'Rated 9/10, 8/10 and 7/10'])(
    'allows "%s"', (t) => expect(hasContactInfo(t)).toBe(false));
  test('applies to profiles and like comments but not to chat', async () => {
    const { a, b, roomId } = await matched(), c = await person('MAN');
    const code = async (r: request.Test) => (await r.expect(400)).body.code;
    expect(await code(call('patch', '/me/profile', a, { bio: 'insta: anu_k' }))).toBe('CONTACT_INFO');
    expect(await code(call('put', '/me/prompts', a, { prompts: [{ promptId: 'get_along', answer: 'call 9876543210' }] }))).toBe('CONTACT_INFO');
    expect(await code(like(a, c, 'text me 9876543210'))).toBe('CONTACT_INFO');
    await call('post', `/rooms/${roomId}/messages`, b, { clientId: randomUUID(), body: 'My number is 9876543210' }).expect(201);
  });
});

describe('kyc', () => {
  const file = (id: string) => join(process.env.UPLOAD_DIR!, `${id}.jpg`);
  const good = { pan: 'abcpe1234f', name: ' Asha   Nair ', dateOfBirth: '1998-01-01', consent: 'true' };
  let card: Buffer;
  beforeAll(async () => { card = await jpeg(); });
  const kyc = (p: P, fields: Record<string, string>, photo = true) => {
    const r = request(app.getHttpServer()).post('/api/v1/me/kyc').set('Authorization', `Bearer ${p.token}`);
    for (const [k, v] of Object.entries(fields)) r.field(k, v);
    return photo ? r.attach('photo', card, 'pan.jpg') : r;
  };
  const verified = async (gender: 'MAN' | 'WOMAN') => {
    const p = await person(gender);
    await db.user.update({ where: { id: p.id }, data: { verifiedAt: new Date() } });
    return p;
  };
  const queue = async (a: Auth) => (await call('get', '/admin/kyc', a).expect(200)).body as KycTask[];

  test('a PAN check by an administrator is needed to take calls and to withdraw', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), p = await person('WOMAN');
    expect((await call('put', '/talk/availability', p, { available: true }).expect(403)).body.code).toBe('KYC_REQUIRED');
    await db.user.update({ where: { id: p.id }, data: { earningsPaise: 30000 } });
    expect((await call('post', '/talk/payouts', p, { upiId: 'asha@okaxis' }).expect(403)).body.code).toBe('KYC_REQUIRED');
    expect((await kyc(p, good).expect(403)).body.code).toBe('SELFIE_FIRST');
    await db.user.update({ where: { id: p.id }, data: { verifiedAt: new Date() } });

    await kyc(p, { ...good, pan: 'ABCCE1234F' }).expect(400); // a company PAN
    await kyc(p, { ...good, consent: 'false' }).expect(400);
    expect((await kyc(p, { ...good, dateOfBirth: '1997-01-01' }).expect(400)).body.code).toBe('DOB_MISMATCH');
    expect((await kyc(p, good, false).expect(400)).body.code).toBe('NO_FILE');
    expect(((await kyc(p, good).expect(201)).body as Me).kyc).toEqual({ status: 'PENDING', rejectReason: null, panLast4: '234F', name: 'ASHA NAIR', aadhaarLinked: null });
    expect((await kyc(p, good).expect(409)).body.code).toBe('KYC_PENDING');
    const row = await db.kycCheck.findFirstOrThrow({ where: { userId: p.id } });
    expect(JSON.stringify(row)).not.toContain('ABCPE1234F');
    const q = await verified('MAN');
    expect((await kyc(q, good).expect(409)).body.code).toBe('PAN_IN_USE');

    // Only administrators see PANs, and every view is recorded.
    await call('get', '/admin/kyc', mod).expect(403);
    await call('post', `/admin/kyc/${row.id}`, mod, { approve: true }).expect(403);
    expect((await call('get', '/admin/counts', boss).expect(200)).body).toMatchObject({ kyc: 1 });
    const [t] = await queue(boss);
    expect(t).toMatchObject({ id: row.id, pan: 'ABCPE1234F', name: 'ASHA NAIR', dateOfBirth: '1998-01-01', otherAccounts: 0, person: { userId: p.id } });
    expect(existsSync(file(t.id))).toBe(true);
    await call('post', `/admin/kyc/${t.id}`, boss, { approve: false, reason: 'UNCLEAR' }).expect(204);
    await call('post', `/admin/kyc/${t.id}`, boss, { approve: true }).expect(409);
    expect(existsSync(file(t.id))).toBe(false);
    expect((await me(p)).kyc).toMatchObject({ status: 'REJECTED', rejectReason: 'UNCLEAR' });
    await call('put', '/talk/availability', p, { available: true }).expect(403);

    // A rejected PAN can be sent from another account, which the reviewer is warned about.
    await kyc(q, good).expect(201);
    const [tq] = await queue(boss);
    expect(tq).toMatchObject({ person: { userId: q.id }, otherAccounts: 1 });
    await call('post', `/admin/kyc/${tq.id}`, boss, { approve: false, reason: 'NOT_SAME_PERSON' }).expect(204);

    await kyc(p, good).expect(201);
    const [t2] = await queue(boss);
    await call('post', `/admin/kyc/${t2.id}`, boss, { approve: true }).expect(204);
    expect((await me(p)).kyc).toEqual({ status: 'APPROVED', rejectReason: null, panLast4: '234F', name: 'ASHA NAIR', aadhaarLinked: null });
    expect((await kyc(p, good).expect(409)).body.code).toBe('KYC_DONE');
    expect((await kyc(q, good).expect(409)).body.code).toBe('PAN_IN_USE');
    // Taking calls also needs an avatar (see the calling-area tests).
    await db.user.update({ where: { id: (await me(p)).userId }, data: { avatarId: randomUUID(), avatarStatus: 'READY' } });
    expect(((await call('put', '/talk/availability', p, { available: true }).expect(200)).body as Me).talkAvailable).toBe(true);
    await call('post', '/talk/payouts', p, { upiId: 'asha@okaxis' }).expect(201);
    const actions = (await db.auditLog.findMany({ where: { targetId: p.id } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['KYC_VIEWED', 'KYC_REJECTED', 'KYC_APPROVED']));
  });

  test('deleting an account removes its KYC and card photo, but keeps the PAN of someone who was paid', async () => {
    const boss = await admin('ADMIN'), p = await verified('WOMAN'), q = await verified('WOMAN');
    await kyc(p, good).expect(201);
    const pending = await db.kycCheck.findFirstOrThrow({ where: { userId: p.id } });
    await call('delete', '/account', p).expect(204);
    expect(await db.kycCheck.count({ where: { userId: p.id } })).toBe(0);
    expect(existsSync(file(pending.id))).toBe(false);

    await kyc(q, { ...good, pan: 'ABCPE9999F' }).expect(201);
    const [t] = await queue(boss);
    await call('post', `/admin/kyc/${t.id}`, boss, { approve: true }).expect(204);
    await db.payout.create({ data: { userId: q.id, amountPaise: 20000, tdsYear: financialYear(), upiId: 'q@okaxis', status: 'PAID' } });
    await call('delete', '/account', q).expect(204);
    expect(await db.kycCheck.findMany({ where: { userId: q.id }, select: { status: true } })).toEqual([{ status: 'APPROVED' }]);
  });

  test('the PAN also stays while a payout is on its way, and goes if that payout is turned down', async () => {
    const boss = await admin('ADMIN');
    const withPayout = async (pan: string) => {
      const p = await verified('WOMAN');
      await db.kycCheck.create({ data: { userId: p.id, status: 'APPROVED', panEnc: sealPan(pan), panHash: panHash(pan), panLast4: pan.slice(-4), name: 'ASHA' } });
      await db.user.update({ where: { id: p.id }, data: { kycAt: new Date(), earningsPaise: 30000 } });
      const payout = ((await call('post', '/talk/payouts', p, { upiId: 'asha@okaxis' }).expect(201)).body as Earnings).payouts[0];
      await call('delete', '/account', p).expect(204);
      return { userId: p.id, payoutId: payout.id };
    };
    const paid = await withPayout('ABCPE5555Z'), refused = await withPayout('ABCPE6666Z');
    await call('post', `/admin/payouts/${paid.payoutId}`, boss, { action: 'PAID', reference: 'UTR42' }).expect(204);
    expect(((await call('get', '/admin/tds', boss).expect(200)).body as AdminTds).entries.find((e) => e.userId === paid.userId)).toMatchObject({ pan: 'ABCPE5555Z', status: 'PAID' });
    expect(await db.kycCheck.count({ where: { userId: refused.userId } })).toBe(1);
    await call('post', `/admin/payouts/${refused.payoutId}`, boss, { action: 'REJECT', reference: 'Wrong UPI ID' }).expect(204);
    expect(await db.kycCheck.count({ where: { userId: refused.userId } })).toBe(0);
  });

  describe('checked with Cashfree', () => {
    const saved = { ...config };
    type Sent = { url: string; headers: Record<string, string>; body: { pan: string; name: string } };
    let sent: Sent[] = [], answer: (s: Sent) => Response = () => { throw new Error('no answer set'); };
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    beforeAll(() => {
      const pem = join(mkdtempSync(join(tmpdir(), 'cf-')), 'public.pem');
      writeFileSync(pem, keys.publicKey.export({ type: 'spki', format: 'pem' }));
      Object.assign(config, { CASHFREE_VERIFY_CLIENT_ID: 'cf_id', CASHFREE_VERIFY_CLIENT_SECRET: 'cf_secret', CASHFREE_VERIFY_ENV: 'sandbox', CASHFREE_VERIFY_PUBLIC_KEY_PATH: pem });
      const real = globalThis.fetch;
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (!String(url).includes('cashfree.com')) return real(url, init);
        const s: Sent = { url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body: JSON.parse(String(init?.body)) };
        sent.push(s);
        return answer(s);
      });
    });
    afterAll(() => { Object.assign(config, saved); jest.restoreAllMocks(); });
    beforeEach(() => { sent = []; });
    const cf = (b: object, status = 200) => new Response(JSON.stringify(b), { status });
    const found = (s: Sent, aadhaar: 'Y' | 'R', match = 'DIRECT_MATCH') => cf({
      pan: s.body.pan, type: 'Individual', reference_id: 17974401, name_provided: s.body.name, registered_name: 'ASHA RAJAN NAIR', valid: true,
      message: 'PAN verified successfully', name_match_score: '92.00', name_match_result: match, aadhaar_seeding_status: aadhaar, pan_status: 'VALID',
    });

    test('a PAN the Income Tax Department does not hold is turned down at once, and the form can be fixed and sent again', async () => {
      const p = await verified('WOMAN');
      answer = (s) => cf({ pan: s.body.pan, reference_id: 17974435, name_provided: null, valid: false, message: 'Invalid PAN', name_match_score: 0, name_match_result: '-' });
      expect((await kyc(p, { ...good, pan: 'ABCPE1111Z' }).expect(422)).body.code).toBe('PAN_INVALID');
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ url: 'https://sandbox.cashfree.com/verification/pan', body: { pan: 'ABCPE1111Z', name: 'ASHA NAIR' },
        headers: { 'x-client-id': 'cf_id', 'x-client-secret': 'cf_secret', 'x-api-version': '2022-10-26' } });
      const signed = privateDecrypt({ key: keys.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, Buffer.from(sent[0].headers['x-cf-signature'], 'base64')).toString();
      expect(signed).toMatch(/^cf_id\.\d{10}$/);
      expect(Math.abs(Number(signed.split('.')[1]) - Date.now() / 1000)).toBeLessThan(60);
      const bad = await db.kycCheck.findFirstOrThrow({ where: { userId: p.id } });
      expect(bad).toMatchObject({ status: 'REJECTED', rejectReason: 'PAN_INVALID', adminId: null, checkPanStatus: 'INVALID' });
      expect(existsSync(file(bad.id))).toBe(false);
      expect((await me(p)).kyc).toMatchObject({ status: 'REJECTED', rejectReason: 'PAN_INVALID' });

      answer = (s) => found(s, 'Y');
      expect(((await kyc(p, { ...good, pan: 'ABCPE2222Z' }).expect(201)).body as Me).kyc).toMatchObject({ status: 'PENDING', aadhaarLinked: true });
    });

    test('the reviewer sees the registered name and Aadhaar link; an unlinked PAN gets the no-PAN TDS rate until it is checked again', async () => {
      const boss = await admin('ADMIN'), p = await verified('WOMAN');
      answer = (s) => found(s, 'R', 'GOOD_PARTIAL_MATCH');
      await kyc(p, { ...good, pan: 'ABCPE3333Z' }).expect(201);
      const [t] = await queue(boss);
      expect(t).toMatchObject({ canCheck: true, check: { panStatus: 'VALID', registeredName: 'ASHA RAJAN NAIR', nameMatch: 'GOOD_PARTIAL_MATCH', nameScore: 92, aadhaar: 'R', error: null } });
      await call('post', `/admin/kyc/${t.id}`, boss, { approve: true }).expect(204);
      expect((await me(p)).kyc).toMatchObject({ status: 'APPROVED', aadhaarLinked: false });

      // Inoperative PAN: 5% from the first rupee, whatever the threshold.
      await db.user.update({ where: { id: p.id }, data: { earningsPaise: 100000 } });
      expect(((await call('get', '/talk/earnings', p).expect(200)).body as Earnings).tds).toMatchObject({ panInoperative: true, ratePct: 5, nextTdsPaise: 5000 });
      const first = ((await call('post', '/talk/payouts', p, { upiId: 'asha@okaxis' }).expect(201)).body as Earnings).payouts[0];
      expect(first).toMatchObject({ amountPaise: 100000, tdsPaise: 5000, netPaise: 95000 });
      await call('post', `/admin/payouts/${first.id}`, boss, { action: 'PAID', reference: 'UTR5' }).expect(204);
      const [entry] = ((await call('get', '/admin/tds', boss).expect(200)).body as AdminTds).entries;
      expect(entry).toMatchObject({ name: 'ASHA RAJAN NAIR', ratePct: 5, panInoperative: true });

      // Linked now: checked again, and back to the normal rule.
      answer = (s) => found(s, 'Y');
      expect(((await call('post', '/me/kyc/check', p).expect(200)).body as Me).kyc.aadhaarLinked).toBe(true);
      expect(sent.at(-1)!.body).toEqual({ pan: 'ABCPE3333Z', name: 'ASHA NAIR' });
      await db.user.update({ where: { id: p.id }, data: { earningsPaise: 100000 } });
      expect(((await call('get', '/talk/earnings', p).expect(200)).body as Earnings).tds).toMatchObject({ panInoperative: false, ratePct: 0.1, nextTdsPaise: 0 });
    });

    test('when Cashfree cannot answer, the review goes ahead, and an administrator can check again', async () => {
      const boss = await admin('ADMIN'), p = await verified('WOMAN');
      answer = () => cf({ type: 'internal_error', code: 'verification_failed', message: 'Authorised source is temporarily unavailable, please try again shortly' }, 502);
      await kyc(p, { ...good, pan: 'ABCPE4444Z' }).expect(201);
      const [t] = await queue(boss);
      expect(t.check).toMatchObject({ panStatus: null, error: 'Cashfree: Authorised source is temporarily unavailable, please try again shortly' });

      answer = (s) => cf({ pan: s.body.pan, valid: false, message: 'Invalid PAN', name_match_result: '-' });
      await call('post', `/admin/kyc/${t.id}/check`, boss).expect(204);
      expect((await me(p)).kyc).toMatchObject({ status: 'REJECTED', rejectReason: 'PAN_INVALID' });
      await call('post', `/admin/kyc/${t.id}/check`, boss).expect(409);
      expect((await db.auditLog.findMany({ where: { targetId: p.id, action: 'KYC_CHECKED' } })).map((a) => a.details)).toEqual([{ kycId: t.id, result: 'INVALID' }]);
    });
  });
});

describe('money', () => {
  test('administrators pay or reject payouts, which is audited; moderators cannot see money', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), p = await person('WOMAN');
    await db.user.update({ where: { id: p.id }, data: { kycAt: new Date(), earningsPaise: 30000 } });
    await call('post', '/talk/payouts', p, { upiId: 'q1@oksbi' }).expect(201);
    await call('get', '/admin/payouts', mod).expect(403);
    await call('get', '/admin/revenue', mod).expect(403);
    expect((await call('get', '/admin/counts', boss).expect(200)).body).toMatchObject({ payouts: 1 });
    const [req] = ((await call('get', '/admin/payouts', boss).expect(200)).body as AdminPayouts).payouts;
    expect(req).toMatchObject({ amountPaise: 30000, upiId: 'q1@oksbi', status: 'REQUESTED', person: { userId: p.id } });

    // Rejected: the money goes back to their earnings, with the reason.
    await call('post', `/admin/payouts/${req.id}`, boss, { action: 'REJECT', reference: 'UPI ID does not exist' }).expect(204);
    await call('post', `/admin/payouts/${req.id}`, boss, { action: 'PAID', reference: 'UTR123456' }).expect(409);
    expect((await me(p)).earningsPaise).toBe(30000);
    // Paid: recorded with the UPI reference.
    await call('post', '/talk/payouts', p, { upiId: 'q1@okhdfcbank' }).expect(201);
    const [again] = ((await call('get', '/admin/payouts', boss).expect(200)).body as AdminPayouts).payouts;
    await call('post', `/admin/payouts/${again.id}`, boss, { action: 'PAID', reference: 'UTR998877' }).expect(204);
    const done = ((await call('get', '/admin/payouts?status=DONE', boss).expect(200)).body as AdminPayouts).payouts;
    expect(done.map((x) => [x.status, x.reference])).toEqual([['PAID', 'UTR998877'], ['REJECTED', 'UPI ID does not exist']]);
    expect((await db.auditLog.findMany({ where: { targetId: p.id }, orderBy: { createdAt: 'asc' } })).map((a) => a.action)).toEqual(['PAYOUT_REJECTED', 'PAYOUT_PAID']);

    const rev = (await call('get', '/admin/revenue?days=7', boss).expect(200)).body as AdminRevenue;
    expect(rev.payouts).toMatchObject({ paidPaise: 30000, requestedCount: 0 });
    expect(rev.calls).toMatchObject({ valuePaise: expect.any(Number), earnerPaise: expect.any(Number) });
  });
});

describe('tds', () => {
  const saved = { ...config };
  // 1% once a person's withdrawals this year pass ₹1,000, to keep the numbers readable.
  beforeAll(() => { Object.assign(config, { TDS_RATE_BPS: 100, TDS_THRESHOLD_INR: 1000, TDS_SECTION: '194-O' }); });
  afterAll(() => { Object.assign(config, saved); });
  const earnings = async (p: P) => (await call('get', '/talk/earnings', p).expect(200)).body as Earnings;
  const ask = async (p: P, paise: number) => {
    await db.user.update({ where: { id: p.id }, data: { earningsPaise: paise } });
    return ((await call('post', '/talk/payouts', p, { upiId: 'tds@okaxis' }).expect(201)).body as Earnings).payouts[0];
  };

  test('nothing is deducted below the threshold; crossing it catches up on the whole year; rejected payouts drop out', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), p = await person('WOMAN');
    await db.user.update({ where: { id: p.id }, data: { verifiedAt: new Date(), kycAt: new Date() } });
    await db.kycCheck.create({ data: { userId: p.id, status: 'APPROVED', panEnc: sealPan('ABCPT1234Q'), panHash: panHash('ABCPT1234Q'), panLast4: '234Q', name: 'TARA' } });
    const pay = (id: string, action: 'PAID' | 'REJECT') => call('post', `/admin/payouts/${id}`, boss, { action, reference: action === 'PAID' ? 'UTR1' : 'Wrong UPI ID' }).expect(204);

    await db.user.update({ where: { id: p.id }, data: { earningsPaise: 60000 } });
    expect((await earnings(p)).tds).toEqual({ section: '194-O', ratePct: 1, thresholdPaise: 100000, year: financialYear(), yearGrossPaise: 0, yearTdsPaise: 0, nextTdsPaise: 0, panInoperative: false });
    const a = await ask(p, 60000); // ₹600 this year: under ₹1,000
    expect(a).toMatchObject({ amountPaise: 60000, tdsPaise: 0, netPaise: 60000 });
    await pay(a.id, 'PAID');

    // ₹1,100 this year: 1% of all of it is ₹11, all taken from this one.
    await db.user.update({ where: { id: p.id }, data: { earningsPaise: 50000 } });
    expect((await earnings(p)).tds).toMatchObject({ yearGrossPaise: 60000, yearTdsPaise: 0, nextTdsPaise: 1100 });
    const b = await ask(p, 50000);
    expect(b).toMatchObject({ amountPaise: 50000, tdsPaise: 1100, netPaise: 48900 });
    await pay(b.id, 'REJECT');
    // Rejected: the whole amount goes back, and its TDS no longer counts.
    const back = await earnings(p);
    expect(back.availablePaise).toBe(50000);
    expect(back.tds).toMatchObject({ yearGrossPaise: 60000, yearTdsPaise: 0, nextTdsPaise: 1100 });
    const c = await ask(p, 50000);
    expect(c.tdsPaise).toBe(1100);
    await pay(c.id, 'PAID');
    // ₹1,300 this year: ₹13 due, ₹11 already deducted.
    const d = await ask(p, 20000);
    expect(d).toMatchObject({ tdsPaise: 200, netPaise: 19800 });
    expect((await earnings(p)).tds).toMatchObject({ yearGrossPaise: 130000, yearTdsPaise: 1300 });

    // The quarter's report: full PANs, so administrators only, and audited.
    await call('get', '/admin/tds', mod).expect(403);
    const r = (await call('get', '/admin/tds', boss).expect(200)).body as AdminTds;
    const mine = r.entries.filter((e) => e.userId === p.id);
    expect(mine.map((e) => [e.grossPaise, e.tdsPaise, e.status])).toEqual([[60000, 0, 'PAID'], [50000, 1100, 'PAID'], [20000, 200, 'REQUESTED']]);
    expect(mine[0]).toMatchObject({ pan: 'ABCPT1234Q', name: 'TARA' });
    expect(r).toMatchObject({ year: financialYear(), section: '194-O', ratePct: 1, thresholdPaise: 100000 });
    expect(r.months).toHaveLength(3);
    expect(r.months.reduce((n, m) => n + m.tdsPaise, 0)).toBe(r.totals.tdsPaise);
    expect(r.years).toContain(financialYear());
    expect((await db.auditLog.findMany({ where: { targetId: p.id, action: 'TDS_VIEWED' } })).length).toBe(1);
    await call('get', '/admin/tds?year=1999-00&quarter=4', boss).expect(200);

    const rev = (await call('get', '/admin/revenue?days=7', boss).expect(200)).body as AdminRevenue;
    expect(rev.payouts.paidTdsPaise).toBeGreaterThanOrEqual(1100);
  });

  test('financial years, quarters and deposit dates follow IST', () => {
    expect(financialYear(new Date('2027-03-31T18:29:00Z'))).toBe('2026-27'); // 23:59 IST on 31 March
    expect(financialYear(new Date('2027-03-31T18:30:00Z'))).toBe('2027-28'); // midnight IST on 1 April
    expect(financialYear(new Date('2099-12-31T00:00:00Z'))).toBe('2099-00');
    expect(isYear('2099-00')).toBe(true); expect(isYear('2026-28')).toBe(false); expect(isYear('2026')).toBe(false);
    expect([4, 7, 10, 1].map((m) => quarterOf(new Date(Date.UTC(2026, m - 1, 15))))).toEqual([1, 2, 3, 4]);
    expect(quarterRange('2026-27', 4)).toEqual({ from: new Date('2026-12-31T18:30:00Z'), to: new Date('2027-03-31T18:30:00Z') });
    expect([dueDate('2026-04'), dueDate('2026-12'), dueDate('2027-03')]).toEqual(['2026-05-07', '2027-01-07', '2027-04-30']);
  });
});

describe('razorpayx payouts', () => {
  const saved = { ...config };
  type Sent = { url: string; method: string; key?: string; body?: Record<string, any> };
  let sent: Sent[] = [], answer: (s: Sent) => Response | Promise<Response> = () => { throw new Error('no answer set'); };
  beforeAll(() => {
    Object.assign(config, { RAZORPAYX_ACCOUNT_NUMBER: '2323230041626905', RAZORPAYX_KEY_ID: 'rzp_test_x', RAZORPAYX_KEY_SECRET: 'x_secret', RAZORPAYX_WEBHOOK_SECRET: 'x_hook', AUTO_PAYOUT_MAX_INR: 5000 });
    const real = globalThis.fetch;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (!String(url).startsWith('https://api.razorpay.com/')) return real(url, init);
      const h = (init?.headers ?? {}) as Record<string, string>;
      const s: Sent = { url: String(url), method: init?.method ?? 'GET', key: h['X-Payout-Idempotency'], body: init?.body ? JSON.parse(String(init.body)) : undefined };
      sent.push(s);
      return answer(s);
    });
  });
  afterAll(() => { Object.assign(config, saved); jest.restoreAllMocks(); });
  beforeEach(() => { sent = []; });
  const ok = (body: object) => new Response(JSON.stringify(body), { status: 200 });
  const hook = (event: string, entity: object, secret = 'x_hook') => {
    const raw = JSON.stringify({ event, payload: { payout: { entity } } });
    return request(app.getHttpServer()).post('/api/v1/payments/razorpayx/webhook').set('content-type', 'application/json')
      .set('x-razorpay-signature', createHmac('sha256', secret).update(raw).digest('hex')).send(raw);
  };
  const ask = async (p: P, paise: number, upiId = 'host@okicici') => {
    await db.user.update({ where: { id: p.id }, data: { kycAt: new Date(), earningsPaise: paise } });
    return ((await call('post', '/talk/payouts', p, { upiId }).expect(201)).body as Earnings).payouts[0];
  };
  const row = (id: string) => db.payout.findUniqueOrThrow({ where: { id } });

  test('a first payout is reviewed and sent on approval; later ones go out by themselves up to the daily limit', async () => {
    const boss = await admin('ADMIN'), p = await person('WOMAN');
    const first = await ask(p, 30000);
    expect(first.status).toBe('REQUESTED'); expect(sent).toHaveLength(0);
    expect((await call('get', '/admin/payouts', boss).expect(200)).body).toMatchObject({ razorpayx: true, autoMaxInr: 5000 });

    answer = () => ok({ id: 'pout_A1', status: 'processing' });
    await call('post', `/admin/payouts/${first.id}`, boss, { action: 'SEND' }).expect(204);
    expect(sent).toEqual([{ url: 'https://api.razorpay.com/v1/payouts', method: 'POST', key: first.id, body: expect.objectContaining({
      account_number: '2323230041626905', amount: 30000, currency: 'INR', mode: 'UPI', purpose: 'payout', reference_id: first.id, queue_if_low_balance: true,
      fund_account: { account_type: 'vpa', vpa: { address: 'host@okicici' }, contact: expect.objectContaining({ type: 'vendor', reference_id: p.id }) },
    }) }]);
    expect(await row(first.id)).toMatchObject({ status: 'SENDING', providerPayoutId: 'pout_A1', providerStatus: 'processing' });
    await call('post', `/admin/payouts/${first.id}`, boss, { action: 'SEND' }).expect(409);

    await hook('payout.processed', { id: 'pout_A1', status: 'processed', utr: 'UTR777' }, 'wrong').expect(400);
    await hook('payout.processed', { id: 'pout_A1', status: 'processed', utr: 'UTR777' }).expect(200);
    // Late or repeated webhooks never move it back.
    await hook('payout.initiated', { id: 'pout_A1', status: 'processing' }).expect(200);
    expect(await row(first.id)).toMatchObject({ status: 'PAID', reference: 'UTR777' });
    expect((await db.auditLog.findMany({ where: { targetId: p.id } })).map((a) => a.action)).toEqual(['PAYOUT_SENT']);

    // Paid before, within the limit: sent at once.
    sent = []; answer = () => ok({ id: 'pout_A2', status: 'queued' });
    const second = await ask(p, 40000);
    expect(second.status).toBe('SENDING');
    expect(sent.map((s) => s.key)).toEqual([second.id]);
    // The bank sends it back: the money returns to their earnings once.
    await hook('payout.reversed', { id: 'pout_A2', status: 'reversed', status_details: { description: 'Beneficiary bank is offline', reason: 'bank_offline' } }).expect(200);
    await hook('payout.reversed', { id: 'pout_A2', status: 'reversed' }).expect(200);
    expect(await row(second.id)).toMatchObject({ status: 'FAILED', reference: 'Beneficiary bank is offline' });
    expect((await me(p)).earningsPaise).toBe(40000);

    // ₹6,000 is over the ₹5,000 a day limit, so it waits for review.
    sent = [];
    expect((await ask(p, 600000)).status).toBe('REQUESTED');
    expect(sent).toHaveLength(0);
  });

  test('RazorpayX sends what is left after TDS', async () => {
    const boss = await admin('ADMIN'), p = await person('WOMAN'), was = { ...config };
    Object.assign(config, { TDS_RATE_BPS: 100, TDS_THRESHOLD_INR: 0 });
    try {
      const x = await ask(p, 30000);
      expect(x).toMatchObject({ amountPaise: 30000, tdsPaise: 300, netPaise: 29700 });
      answer = () => ok({ id: 'pout_T1', status: 'processing' });
      await call('post', `/admin/payouts/${x.id}`, boss, { action: 'SEND' }).expect(204);
      expect(sent[0].body).toMatchObject({ amount: 29700, notes: { earned_paise: '30000', tds_paise: '300' } });
    } finally { Object.assign(config, { TDS_RATE_BPS: was.TDS_RATE_BPS, TDS_THRESHOLD_INR: was.TDS_THRESHOLD_INR }); }
  });

  test('a refusal gives the money back; a lost answer is retried with the same key and then followed up', async () => {
    const p = await person('WOMAN');
    await db.payout.create({ data: { userId: p.id, amountPaise: 10000, tdsYear: financialYear(), upiId: 'host@okaxis', status: 'PAID', reference: 'UTR1', sentAt: new Date(Date.now() - 3 * 86400_000) } });

    answer = () => new Response(JSON.stringify({ error: { description: 'Invalid VPA address' } }), { status: 400 });
    const refused = await ask(p, 20000, 'nobody@okaxis');
    expect(await row(refused.id)).toMatchObject({ status: 'FAILED', reference: 'Invalid VPA address' });
    expect((await me(p)).earningsPaise).toBe(20000);

    answer = () => { throw new TypeError('fetch failed'); };
    const lost = await ask(p, 20000);
    expect(await row(lost.id)).toMatchObject({ status: 'SENDING', providerPayoutId: null });
    expect((await call('post', '/talk/payouts', p, { upiId: 'host@okaxis' }).expect(409)).body.code).toBe('PAYOUT_OPEN');

    await db.payout.update({ where: { id: lost.id }, data: { sentAt: new Date(Date.now() - 120_000) } });
    sent = []; answer = () => ok({ id: 'pout_B9', status: 'processing' });
    await app.get(PayoutsService).reconcile();
    expect(sent.map((s) => [s.method, s.key])).toEqual([['POST', lost.id]]);
    expect(await row(lost.id)).toMatchObject({ status: 'SENDING', providerPayoutId: 'pout_B9' });

    sent = []; answer = (s) => ok(s.url.endsWith('/payouts/pout_B9') ? { id: 'pout_B9', status: 'processed', utr: 'UTR9' } : {});
    await app.get(PayoutsService).reconcile();
    expect(sent.map((s) => [s.method, s.url])).toEqual([['GET', 'https://api.razorpay.com/v1/payouts/pout_B9']]);
    expect(await row(lost.id)).toMatchObject({ status: 'PAID', reference: 'UTR9' });
  });
});

describe('team', () => {
  test('only owners manage staff; the last owner stays, and nobody changes their own account', async () => {
    const owner = await admin('OWNER'), boss = await admin('ADMIN');
    await call('get', '/admin/team', boss).expect(403);
    await call('post', '/admin/team', boss, { email: 'x@test.local', name: 'X', role: 'OWNER' }).expect(403);
    expect((await call('get', '/admin/me', owner).expect(200)).body).toMatchObject({ role: 'OWNER' });

    const made = (await call('post', '/admin/team', owner, { email: ' New@Test.Local ', name: 'New mod', role: 'MODERATOR' }).expect(201)).body as StaffSecret;
    expect(made.member).toMatchObject({ email: 'new@test.local', role: 'MODERATOR', disabled: false, lastLoginAt: null });
    expect(made.otpauthUrl).toContain(`secret=${made.authenticatorKey}`);
    await call('post', '/admin/team', owner, { email: 'new@test.local', name: 'Again', role: 'ADMIN' }).expect(409);
    // The one-time password and key sign in, once.
    const login = { email: 'new@test.local', password: made.password, code: totp(made.authenticatorKey, currentStep()) };
    const res = await call('post', '/admin/login', {}, login).expect(200);
    const fresh = { cookie: String(res.headers['set-cookie'][0]).split(';')[0] };
    expect((await call('get', '/admin/me', fresh).expect(200)).body).toMatchObject({ role: 'MODERATOR' });

    // Disabling signs them out; a reset gives a new password and key.
    await call('patch', `/admin/team/${made.member.id}`, owner, { disabled: true }).expect(200);
    await call('get', '/admin/me', fresh).expect(401);
    const reset = (await call('post', `/admin/team/${made.member.id}/reset`, owner).expect(201)).body as StaffSecret;
    expect(reset.password).not.toBe(made.password);

    await call('patch', `/admin/team/${owner.id}`, owner, { role: 'ADMIN' }).expect(409);
    await call('post', `/admin/team/${owner.id}/reset`, owner).expect(409);
    // Promote the admin; then they can demote the first owner, who loses team access.
    await call('patch', `/admin/team/${boss.id}`, owner, { role: 'OWNER' }).expect(200);
    await call('patch', `/admin/team/${owner.id}`, boss, { role: 'ADMIN' }).expect(200);
    await call('get', '/admin/team', owner).expect(403);

    const team = (await call('get', '/admin/team', boss).expect(200)).body as StaffMember[];
    expect(team.find((m) => m.id === owner.id)).toMatchObject({ role: 'ADMIN', lastLoginAt: expect.any(String) });
    expect(team.find((m) => m.id === made.member.id)).toMatchObject({ disabled: true });
    expect((await db.auditLog.findMany({ where: { action: { startsWith: 'STAFF_' } } })).map((a) => a.action).sort())
      .toEqual(['STAFF_ADDED', 'STAFF_CHANGED', 'STAFF_CHANGED', 'STAFF_CHANGED', 'STAFF_RESET']);
  });

  test('two owners removing each other at once leaves one owner', async () => {
    const a = await admin('OWNER'), b = await admin('OWNER');
    const res = await Promise.all([
      call('patch', `/admin/team/${b.id}`, a, { role: 'ADMIN' }),
      call('patch', `/admin/team/${a.id}`, b, { disabled: true }),
    ]);
    // Whichever lands second is refused: its sender is no longer an owner (or would be the last).
    expect(res.map((r) => r.status).sort()).toEqual([200, expect.any(Number)]);
    expect(['OWNER_ONLY', 'LAST_OWNER']).toContain(res.find((r) => r.status !== 200)!.body.code);
    expect(await db.adminUser.count({ where: { role: 'OWNER', disabledAt: null } })).toBe(1);
  });
});

describe('dashboard', () => {
  test('overview counts people; money is hidden from moderators', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), w = await person('WOMAN'), m = await person('MAN');
    await db.user.update({ where: { id: w.id }, data: { plan: 'PREMIUM', planExpiresAt: new Date(Date.now() + 3 * 86400_000), verifiedAt: new Date() } });
    await db.user.update({ where: { id: m.id }, data: { plan: 'ELITE', planExpiresAt: new Date(Date.now() - 1000) } });
    await db.order.createMany({ data: [
      { userId: w.id, sku: 'PREMIUM_1M', amountInr: 999, provider: 'razorpay', status: 'PAID', paidAt: new Date() },
      { userId: m.id, sku: 'SPARKS_399', amountInr: 399, provider: 'razorpay', status: 'PAID', paidAt: new Date() },
      { userId: m.id, sku: 'PREMIUM_1M', amountInr: 999, provider: 'razorpay', status: 'CREATED' },
    ] });
    const low = (await call('get', '/admin/overview', mod).expect(200)).body as AdminOverview;
    expect(low.money).toBeNull();
    expect(low.users).toMatchObject({ total: 2, paid: 1, verified: 1 });
    const o = (await call('get', '/admin/overview', boss).expect(200)).body as AdminOverview;
    expect(o.money).toMatchObject({ todayPaise: 139800, last30Paise: 139800, expiring7d: 1 });
    expect(o.money!.daily).toHaveLength(30);
    expect(o.money!.daily.at(-1)).toMatchObject({ plansPaise: 99900, otherPaise: 39900 });
    expect(o.money!.paidByPlan.find((p) => p.plan === 'PREMIUM')).toMatchObject({ active: 1 });
    expect(o.money!.paidByPlan.find((p) => p.plan === 'ELITE')).toMatchObject({ active: 0 });
  });

  test('users list searches by name or phone digits and filters; moderators cannot open it', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), w = await person('WOMAN'), m = await person('MAN');
    await db.user.update({ where: { id: m.id }, data: { plan: 'STANDARD', planExpiresAt: null } });
    await call('get', '/admin/users', mod).expect(403);
    const all = (await call('get', '/admin/users', boss).expect(200)).body as AdminUsers;
    expect(all).toMatchObject({ total: 2, next: null });
    expect(all.rows[0]).toMatchObject({ userId: m.id, planActive: true, phoneHint: `ending ${m.phone.slice(-4)}` });
    expect(JSON.stringify(all)).not.toContain(m.phone);
    const byPhone = (await call('get', `/admin/users?search=${w.phone.slice(-6)}`, boss).expect(200)).body as AdminUsers;
    expect(byPhone.rows.map((r) => r.userId)).toEqual([w.id]);
    const name = (await db.profile.findUnique({ where: { userId: w.id } }))!.name!;
    const byName = (await call('get', `/admin/users?search=${name.toLowerCase()}`, boss).expect(200)).body as AdminUsers;
    expect(byName.rows.map((r) => r.userId)).toEqual([w.id]);
    const paid = (await call('get', '/admin/users?filter=paid', boss).expect(200)).body as AdminUsers;
    expect(paid.rows.map((r) => r.userId)).toEqual([m.id]);
  });

  test('a plan can be given, extended and ended, and each change is audited', async () => {
    const mod = await admin(), boss = await admin('ADMIN'), p = await person('WOMAN');
    const give = { action: 'GIVE', plan: 'PREMIUM', days: 7, note: 'Payment went through but plan did not start' };
    await call('post', `/admin/people/${p.id}/plan`, mod, give).expect(403);
    await call('post', `/admin/people/${p.id}/plan`, boss, { ...give, days: 0 }).expect(400);
    await call('post', `/admin/people/${p.id}/plan`, boss, give).expect(204);
    const first = (await me(p)).planExpiresAt!;
    expect(new Date(first).getTime()).toBeGreaterThan(Date.now() + 6.9 * 86400_000);
    await call('post', `/admin/people/${p.id}/plan`, boss, { ...give, days: 3 }).expect(204);
    expect(new Date((await me(p)).planExpiresAt!).getTime() - new Date(first).getTime()).toBe(3 * 86400_000);
    const subs = (await call('get', '/admin/subscriptions', boss).expect(200)).body as AdminSubscriptions;
    expect(subs).toMatchObject({ active: 1, expiring7d: 0 });
    expect(subs.rows.map((r) => r.userId)).toEqual([p.id]);
    const detail = (await call('get', `/admin/people/${p.id}`, boss).expect(200)).body as PersonDetail;
    expect(detail.account).toMatchObject({ plan: 'PREMIUM', planActive: true, kyc: 'NONE' });
    expect(((await call('get', `/admin/people/${p.id}`, mod).expect(200)).body as PersonDetail).account).toBeNull();

    await call('post', `/admin/people/${p.id}/plan`, boss, { action: 'END', note: 'Refunded' }).expect(204);
    expect((await me(p)).plan).toBe('FREE');
    await db.user.update({ where: { id: p.id }, data: { plan: 'ELITE', planExpiresAt: null } });
    await call('post', `/admin/people/${p.id}/plan`, boss, { ...give, plan: 'ELITE' }).expect(409);
    const actions = (await db.auditLog.findMany({ where: { targetId: p.id, action: { startsWith: 'PLAN_' } }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(['PLAN_GIVEN', 'PLAN_GIVEN', 'PLAN_ENDED']);
  });

  test('payments list filters by status and kind', async () => {
    const boss = await admin('ADMIN'), p = await person('MAN');
    await db.order.createMany({ data: [
      { userId: p.id, sku: 'PREMIUM_1M', amountInr: 999, provider: 'razorpay', status: 'PAID', paidAt: new Date() },
      { userId: p.id, sku: 'SPARKS_399', amountInr: 399, provider: 'razorpay', status: 'FAILED' },
    ] });
    const all = (await call('get', '/admin/orders', boss).expect(200)).body as AdminOrders;
    expect(all).toMatchObject({ paidPaise: 99900, paidCount: 1 });
    expect(all.rows).toHaveLength(2);
    expect(all.rows[0].person).toMatchObject({ userId: p.id, name: expect.any(String) });
    const sparks = (await call('get', '/admin/orders?kind=SPARKS', boss).expect(200)).body as AdminOrders;
    expect(sparks.rows.map((o) => [o.sku, o.status])).toEqual([['SPARKS_399', 'FAILED']]);
    expect(sparks.paidCount).toBe(0);
    expect(((await call('get', '/admin/calls?days=7', boss).expect(200)).body as AdminCalls).totals).toMatchObject({ count: 0 });
  });

  test('settings say which services are on, never the keys', async () => {
    const mod = await admin(), boss = await admin('ADMIN');
    await call('get', '/admin/settings', mod).expect(403);
    const s = (await call('get', '/admin/settings', boss).expect(200)).body as AdminSettings;
    expect(s).toMatchObject({ otp: expect.any(String), tds: { section: expect.any(String) } });
    const text = JSON.stringify(s);
    for (const k of ['RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'CASHFREE_VERIFY_CLIENT_SECRET', 'KYC_SECRET', 'JWT_SECRET'] as const) {
      const v = (config as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.length > 3) expect(text).not.toContain(v);
    }
  });
});

describe('prices', () => {
  test('owners change prices; the app and new orders use them; each change is audited', async () => {
    const owner = await admin('OWNER'), boss = await admin('ADMIN'), p = await person('MAN');
    const change = { prices: { STANDARD_1M: 349, SPARKS_399: 449 }, note: 'New year prices' };
    await call('put', '/admin/prices', boss, change).expect(403);
    await call('put', '/admin/prices', owner, { prices: { STANDARD_1M: 0 }, note: 'x' }).expect(400);
    await call('put', '/admin/prices', owner, { prices: { NOT_A_SKU: 10 }, note: 'x' }).expect(400);
    await call('put', '/admin/prices', owner, { prices: {}, note: 'x' }).expect(400);
    await call('put', '/admin/prices', owner, { prices: { STANDARD_1M: 349 } }).expect(400);

    const rows = (await call('put', '/admin/prices', owner, change).expect(200)).body as AdminSettings['prices'];
    expect(rows.find((r) => r.sku === 'STANDARD_1M')).toMatchObject({ priceInr: 349, defaultInr: 299, updatedBy: 'OWNER', updatedAt: expect.any(String) });
    expect(rows.find((r) => r.sku === 'BOOST_5')).toMatchObject({ priceInr: 99, updatedAt: null });
    await call('put', '/admin/prices', owner, change).expect(409);
    // Administrators see them, read-only.
    expect(((await call('get', '/admin/settings', boss).expect(200)).body as AdminSettings).prices.find((r) => r.sku === 'SPARKS_399')).toMatchObject({ priceInr: 449 });

    const live = (await call('get', '/payments/prices', p).expect(200)).body as Record<string, number>;
    expect(live).toMatchObject({ STANDARD_1M: 349, SPARKS_399: 449, BOOST_5: 99 });
    await call('get', '/payments/prices').expect(401);

    // Orders are made at the live price; a price the app showed before the change is refused.
    const o = (await call('post', '/payments/orders', p, { sku: 'STANDARD_1M', expectedInr: 349 }).expect(201)).body as { amountInr: number; orderId: string };
    expect(o.amountInr).toBe(349);
    expect((await call('post', '/payments/orders', p, { sku: 'STANDARD_1M', expectedInr: 299 }).expect(409)).body.code).toBe('PRICE_CHANGED');
    // A change after the order was made doesn't touch it.
    await call('put', '/admin/prices', owner, { prices: { STANDARD_1M: 399 }, note: 'Again' }).expect(200);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.orderId } })).amountInr).toBe(349);

    // Back to the default: the stored row goes, so the catalog decides again.
    await call('put', '/admin/prices', owner, { prices: { STANDARD_1M: 299, SPARKS_399: 399 }, note: 'Undo' }).expect(200);
    expect(await db.price.count()).toBe(0);
    const audits = await db.auditLog.findMany({ where: { action: 'PRICES_CHANGED' }, orderBy: { createdAt: 'asc' } });
    expect(audits).toHaveLength(3);
    expect(audits[0].details).toMatchObject({ note: 'New year prices', changes: [{ sku: 'STANDARD_1M', from: 299, to: 349 }, { sku: 'SPARKS_399', from: 399, to: 449 }] });
  });
});
