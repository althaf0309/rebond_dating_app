/**
 * Fictional demo people for local development, with drawn avatars instead of photos.
 * Re-running replaces them. Sign in as +91 90000 00001 (a Plus account with likes waiting) or ...00002 (Free).
 */
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { DISTRICTS, EDUCATION, FAMILY_PLANS, HABITS, INTENTIONS, INTERESTS } from '@app/shared';
import sharp from 'sharp';
import { demoDetails } from './demo-details';
import { config } from '../src/config';
import { panHash, sealPan } from '../src/kyc/pan';

if (config.NODE_ENV === 'production') throw new Error('Refusing to seed demo people in production');
const db = new PrismaClient(), dir = resolve(__dirname, '..', config.UPLOAD_DIR);
const phoneOf = (i: number) => `+9190000${String(i + 1).padStart(5, '0')}`;

const WOMEN = ['Meera', 'Anjali', 'Diya', 'Fathima', 'Gayathri', 'Nila', 'Riya', 'Sneha', 'Aparna', 'Teresa', 'Lakshmi', 'Zara'];
const MEN = ['Arjun', 'Rahul', 'Nikhil', 'Faisal', 'Vishnu', 'Joel', 'Adithya', 'Sanjay', 'Kiran', 'Basil', 'Hari', 'Imran'];
const ANSWERS: Record<string, string[]> = {
  perfect_sunday: ['Puttu and kadala, then a slow drive to Varkala.', 'A long nap, a longer novel.', 'Football at six, biryani by one.'],
  chai_or_coffee: ['Chai. Thattukada chai, specifically.', 'Filter coffee, and I will argue about it.', 'Both, but never before 9.'],
  get_along: ['you send voice notes longer than a minute.', 'you can laugh at bad puns.', 'you never say no to monsoon rides.'],
  first_date: ['Fort Kochi walk, then whichever cafe has a seat.', 'Bookshop first, lime soda second.', 'A matinee and honest reviews after.'],
  green_flag: ['Kind to waiters, always.', 'Asks a follow-up question.', 'Calls their mother back.'],
};
const WORK = ['Software engineer, Infopark', 'Doctor', 'Architect', 'Teacher', 'Chartered accountant', 'Designer', 'Marine engineer', 'Nurse'];
const HUES = [262, 330, 12, 164, 210, 36];
const avatar = (i: number, k: number) => {
  const h = HUES[(i + k * 2) % HUES.length], skin = ['#8d5a3b', '#a56b46', '#c08a5e', '#704328'][i % 4], woman = i % 2 === 0;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200">
    <rect width="900" height="1200" fill="hsl(${h},42%,${k ? 34 : 62}%)"/>
    <circle cx="${k ? 180 : 700}" cy="260" r="150" fill="hsl(${h + 30},70%,${k ? 48 : 76}%)"/>
    ${woman ? '<path d="M250 560 Q250 270 450 270 Q650 270 650 560 L670 900 L230 900 Z" fill="#1d1420"/>' : ''}
    <path d="M130 1200 Q150 870 450 850 Q750 870 770 1200 Z" fill="hsl(${h + 180},45%,${k ? 62 : 36}%)"/>
    <rect x="385" y="700" width="130" height="190" rx="60" fill="${skin}"/><ellipse cx="450" cy="560" rx="155" ry="195" fill="${skin}"/>
    <path d="M290 540 Q290 350 450 345 Q610 350 610 540 Q560 430 450 430 Q340 430 290 540 Z" fill="#1d1420"/></svg>`)).jpeg({ quality: 85 });
};

async function main() {
  const people = Array.from({ length: 24 }, (_, i) => ({ i, name: (i % 2 ? MEN : WOMEN)[i >> 1], gender: i % 2 ? ('MAN' as const) : ('WOMAN' as const) }));
  const old = await db.user.findMany({ where: { phone: { in: people.map((p) => phoneOf(p.i)) } }, include: { photos: true } });
  const oldIds = old.map((u) => u.id), either = (a: string, b: string) => ({ OR: [{ [a]: { in: oldIds } }, { [b]: { in: oldIds } }] });
  await db.room.deleteMany({ where: { match: null, members: { some: { userId: { in: oldIds } } } } });
  const matches = await db.match.findMany({ where: either('userAId', 'userBId') });
  await db.match.deleteMany({ where: { id: { in: matches.map((m) => m.id) } } });
  await db.room.deleteMany({ where: { id: { in: matches.map((m) => m.roomId) } } });
  await db.like.deleteMany({ where: either('fromId', 'toId') });
  await db.pass.deleteMany({ where: either('fromId', 'toId') });
  await db.block.deleteMany({ where: either('blockerId', 'blockedId') });
  await db.report.deleteMany({ where: either('reporterId', 'reportedId') });
  await db.user.deleteMany({ where: { id: { in: oldIds } } });
  await Promise.all([...old.flatMap((u) => u.photos.map((p) => p.id)), ...old.flatMap((u) => (u.avatarId ? [u.avatarId] : []))].map((id) => rm(join(dir, `${id}.jpg`), { force: true })));

  await mkdir(dir, { recursive: true });
  const created: { id: string; photoId: string }[] = [];
  const promptIds = Object.keys(ANSWERS);
  for (const { i, name, gender } of people) {
    const d = DISTRICTS[i < 2 ? 6 : (i * 5) % DISTRICTS.length], photos = [randomUUID(), randomUUID()], age = 23 + ((i * 7) % 11);
    await Promise.all(photos.map((id, k) => avatar(i, k).toFile(join(dir, `${id}.jpg`))));
    // People taking calls need approved KYC; theirs is a made-up PAN.
    const takesCalls = i > 1 && i % 3 === 0, pan = `DEMP${name[0]}${1000 + i}Z`;
    // The Calling area shows only avatars; demo people get a drawing (the real ones come from OpenAI).
    const avatarId = takesCalls || i < 2 ? randomUUID() : null;
    if (avatarId) await avatar(i + 3, 1).toFile(join(dir, `${avatarId}.jpg`));
    const user = await db.user.create({
      data: {
        kycAt: takesCalls ? new Date() : null,
        kycChecks: takesCalls ? { create: { status: 'APPROVED', panEnc: sealPan(pan), panHash: panHash(pan), panLast4: pan.slice(-4), name: name.toUpperCase(), reviewedAt: new Date() } } : undefined,
        avatarId, avatarStatus: avatarId ? 'READY' : 'NONE', avatarConsentAt: avatarId ? new Date() : null, avatarAt: avatarId ? new Date() : null,
        phone: phoneOf(i), plan: i === 0 ? 'STANDARD' : 'FREE', talkAvailable: takesCalls, verifiedAt: i % 3 ? null : new Date(), lastActiveAt: new Date(Date.now() - i * 5 * 3600_000),
        profile: {
          create: {
            name, gender, dateOfBirth: new Date(Date.UTC(new Date().getUTCFullYear() - age, 0, 1 + i)), districtId: d.id,
            intention: INTENTIONS[i % INTENTIONS.length].id, languages: i % 3 ? ['ml', 'en'] : ['ml', 'en', 'hi'],
            interests: [0, 3, 7, 10].map((k) => INTERESTS[(i + k) % INTERESTS.length].id), bio: '',
            heightCm: gender === 'MAN' ? 165 + ((i * 7) % 20) : 152 + ((i * 5) % 18), work: WORK[i % WORK.length],
            education: EDUCATION[2 + (i % 2)].id, relationshipType: 'MONOGAMY', familyPlans: FAMILY_PLANS[i % FAMILY_PLANS.length].id,
            children: 'NONE', drinking: HABITS[(i + 1) % 3].id, smoking: i % 5 ? 'NO' : 'SOMETIMES',
            details: demoDetails(i, d.id),
          },
        },
        preferences: { create: { interestedIn: [gender === 'MAN' ? 'WOMAN' : 'MAN'], minAge: 21, maxAge: 38, maxDistanceKm: 600 } },
        photos: { create: photos.map((id, position) => ({ id, position, status: 'APPROVED' as const })) },
        prompts: { create: [0, 1].map((k) => { const p = promptIds[(i + k * 2) % promptIds.length]; return { promptId: p, answer: ANSWERS[p][(i + k) % 3], position: k }; }) },
      },
    });
    await db.$executeRaw`UPDATE profiles SET location = ST_SetSRID(ST_MakePoint(${d.lng}::float8, ${d.lat}::float8), 4326)::geography WHERE user_id = ${user.id}::uuid`;
    created.push({ id: user.id, photoId: photos[0] });
  }
  const comments = ['That light is lovely. Where was this?', null, 'Okay, now I need the story behind this one.'];
  for (const [to, froms] of [[0, [3, 5, 7]], [1, [2, 4, 6]]] as const) {
    for (const [k, from] of froms.entries()) {
      await db.like.create({ data: { fromId: created[from].id, toId: created[to].id, targetType: 'PHOTO', targetId: created[to].photoId, comment: comments[k] } });
    }
  }
  console.log(`Seeded ${created.length} demo people.`);
}
main().finally(() => db.$disconnect());
