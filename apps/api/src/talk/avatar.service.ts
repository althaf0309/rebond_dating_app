import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { LIMITS } from '@app/shared';
import type { Me } from '@app/shared';
import { fail, PrismaService, RateLimiter } from '../common';
import { config } from '../config';
import { MediaStore } from '../profiles/media';
import { ProfilesService } from '../profiles/profiles.service';
import { RealtimeGateway } from '../realtime.gateway';

/** What the image model is asked for. The style is described, not named after any studio. */
const PROMPT = [
  'Redraw the person in this photo as a hand-painted anime-style portrait illustration:',
  'soft watercolour textures, gentle cel shading, warm natural light, clean expressive linework.',
  'Keep their hair, skin tone, face shape, glasses and expression, so it is clearly them,',
  'but make it unmistakably a drawing, not a photo. Head and shoulders, centred, facing the viewer,',
  'fully clothed as in the photo, on a calm pastel sky-and-meadow background.',
  'No text, no logos, no other people.',
].join(' ');

/**
 * Calling-area avatars. Real photos are never shown in the Calling area; people there see an
 * illustration drawn from the person's main approved photo instead. Drawing it sends that photo
 * to OpenAI, so it only happens after the person agrees (`avatarConsentAt`). Without an API key,
 * development draws a placeholder from the name alone, and production refuses.
 */
@Injectable()
export class AvatarService {
  private readonly log = new Logger('Avatars');
  private readonly drawing = new Set<string>();
  constructor(
    private readonly db: PrismaService, private readonly media: MediaStore, private readonly profiles: ProfilesService,
    private readonly limiter: RateLimiter, private readonly realtime: RealtimeGateway,
  ) {}

  /** Agrees to the avatar and starts drawing it. Returns at once; drawing takes up to a minute. */
  async request(userId: string): Promise<Me> {
    if (!config.OPENAI_API_KEY && config.NODE_ENV === 'production') throw fail(503, 'AVATARS_UNAVAILABLE', 'Avatars are not available right now');
    const u = await this.profiles.requireComplete(userId);
    const photo = u.photos.find((p) => p.status === 'APPROVED');
    if (!photo) throw fail(409, 'NO_APPROVED_PHOTO', 'Your avatar is drawn from an approved photo. Try again once one is approved.');
    if (this.drawing.has(userId) && u.avatarStatus === 'PENDING') throw fail(409, 'AVATAR_PENDING', 'Your avatar is still being drawn');
    await this.limiter.hit(`avatar:${userId}`, LIMITS.avatarsPerDay, 24 * 3600);
    await this.db.user.update({ where: { id: userId }, data: { avatarStatus: 'PENDING', avatarConsentAt: new Date() } });
    this.drawing.add(userId);
    void this.draw(userId, photo.id, u.profile?.name ?? '').finally(() => this.drawing.delete(userId));
    return this.profiles.me(userId);
  }

  /** Withdraws consent: the avatar is deleted, and without one they stop taking calls. */
  async remove(userId: string): Promise<Me> {
    const u = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    await this.db.user.update({ where: { id: userId }, data: { avatarId: null, avatarStatus: 'NONE', avatarConsentAt: null, avatarAt: null, talkAvailable: false } });
    if (u.avatarId) await this.media.remove(u.avatarId);
    if (u.talkAvailable) this.realtime.toUser(userId, 'talk:updated', {});
    return this.profiles.me(userId);
  }

  private async draw(userId: string, photoId: string, name: string) {
    try {
      const image = config.OPENAI_API_KEY ? await this.openai(await this.media.read(photoId)) : await this.placeholder(userId, name);
      const id = randomUUID();
      await this.media.save(id, image);
      const before = await this.db.user.findUnique({ where: { id: userId } });
      // Only if nothing changed meanwhile: consent withdrawn or the account closed drops the drawing.
      const n = await this.db.user.updateMany({
        where: { id: userId, status: 'ACTIVE', avatarStatus: 'PENDING', avatarConsentAt: { not: null } },
        data: { avatarId: id, avatarStatus: 'READY', avatarAt: new Date() },
      });
      if (!n.count) { await this.media.remove(id); return; }
      if (before?.avatarId) await this.media.remove(before.avatarId);
    } catch (e) {
      this.log.warn(`Avatar for ${userId} failed: ${(e as Error).message}`);
      await this.db.user.updateMany({ where: { id: userId, avatarStatus: 'PENDING' }, data: { avatarStatus: 'FAILED' } }).catch(() => {});
    } finally {
      this.realtime.toUser(userId, 'account:updated', {});
    }
  }

  /** OpenAI image edit: the photo in, one illustration out. */
  private async openai(photo: Buffer): Promise<Buffer> {
    const small = await sharp(photo).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const form = new FormData();
    form.append('model', config.OPENAI_IMAGE_MODEL);
    form.append('image[]', new Blob([new Uint8Array(small)], { type: 'image/jpeg' }), 'photo.jpg');
    form.append('prompt', PROMPT);
    form.append('size', '1024x1024');
    form.append('quality', 'medium');
    form.append('output_format', 'jpeg');
    form.append('n', '1');
    const res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST', headers: { Authorization: `Bearer ${config.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(180_000),
    });
    const body = (await res.json().catch(() => null)) as { data?: { b64_json?: string }[]; error?: { code?: string; message?: string } } | null;
    const b64 = body?.data?.[0]?.b64_json;
    if (!res.ok || !b64) throw new Error(`OpenAI ${res.status} ${body?.error?.code ?? body?.error?.message ?? 'no image returned'}`);
    return Buffer.from(b64, 'base64');
  }

  /** Development without a key: a simple drawn character in colours picked from the user id. No photo is used. */
  private async placeholder(userId: string, name: string) {
    const h = createHash('sha256').update(userId).digest();
    const sky = `hsl(${h[0]! % 360} 70% 82%)`, hair = `hsl(${h[1]! % 360} 35% ${20 + (h[2]! % 25)}%)`, skin = `hsl(${20 + (h[3]! % 15)} ${40 + (h[4]! % 25)}% ${55 + (h[5]! % 25)}%)`;
    const letter = (name.trim()[0] ?? '?').toUpperCase().replace(/[<>&"']/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#F4FAF0"/></linearGradient></defs>
      <rect width="512" height="512" fill="url(#g)"/><ellipse cx="256" cy="560" rx="190" ry="150" fill="#6FA8DC"/>
      <ellipse cx="256" cy="250" rx="108" ry="122" fill="${skin}"/><path d="M146 240 C140 120 372 120 366 240 C340 170 180 170 146 240 Z" fill="${hair}"/>
      <circle cx="216" cy="262" r="10" fill="#2B2B2B"/><circle cx="296" cy="262" r="10" fill="#2B2B2B"/><path d="M226 312 Q256 334 286 312" stroke="#8A4B3C" stroke-width="6" fill="none" stroke-linecap="round"/>
      <text x="256" y="476" font-family="sans-serif" font-size="44" font-weight="700" fill="#FFFFFF" text-anchor="middle">${letter}</text></svg>`;
    return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
  }
}
