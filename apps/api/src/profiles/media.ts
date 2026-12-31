import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Controller, Get, Injectable, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import sharp from 'sharp';
import { Public } from '../auth/access.service';
import { fail, hmac, safeEqual } from '../common';
import { config } from '../config';

const HOUR = 3600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Its own key, derived from the media secret, so blur tokens and signed links never share one. */
const blurKey = () => createHash('sha256').update(`blur-token.${config.MEDIA_SECRET}`).digest();

/** Voice notes: the containers phones and browsers record, recognised by their first bytes. */
function audioType(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav';
  if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return null;
}

/** Local-disk photo store. Replace save/read/remove with S3 calls for production. */
@Injectable()
export class MediaStore {
  private readonly dir = resolve(config.UPLOAD_DIR);
  private path(id: string) { return join(this.dir, `${id}.jpg`); }

  /** Re-encoding proves the file is a real image and strips EXIF, which can hold a home GPS position. */
  async save(id: string, input: Buffer) {
    let jpeg: Buffer;
    try {
      jpeg = await sharp(input, { limitInputPixels: 50_000_000 }).rotate()
        .resize(1440, 1920, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    } catch {
      throw fail(400, 'BAD_IMAGE', 'That file is not a photo we can read');
    }
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(id), jpeg);
  }
  /** Stored as sent: the format is checked, and audio carries no location metadata to strip. */
  async saveAudio(id: string, input: Buffer) {
    if (!audioType(input)) throw fail(400, 'BAD_AUDIO', 'That voice note could not be read');
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, `${id}.aud`), input);
  }
  read(id: string) { return readFile(this.path(id)); }
  /** A photo or a voice note, with its content type. */
  async readAny(id: string): Promise<{ file: Buffer; type: string }> {
    try { return { file: await readFile(this.path(id)), type: 'image/jpeg' }; } catch { /* not a photo */ }
    const file = await readFile(join(this.dir, `${id}.aud`));
    return { file, type: audioType(file) ?? 'application/octet-stream' };
  }
  async remove(id: string) {
    await Promise.all([rm(this.path(id), { force: true }), rm(join(this.dir, `${id}.aud`), { force: true })]);
  }

  /** Relative and valid for 1-2 hours. Expiry is rounded so the URL stays cacheable. */
  signedUrl(id: string) {
    const exp = (Math.floor(Date.now() / 1000 / HOUR) + 2) * HOUR;
    return `/api/v1/media/${id}?exp=${exp}&sig=${hmac(config.MEDIA_SECRET, `${id}.${exp}`)}`;
  }
  isValid(id: string, exp: string, sig: string) {
    return Number(exp) > Date.now() / 1000 && safeEqual(sig, hmac(config.MEDIA_SECRET, `${id}.${exp}`));
  }

  /**
   * A link that serves only a tiny, heavily blurred copy of a photo, for the free plan's Likes.
   * The photo id and expiry are encrypted with a fresh IV each time, so the link reveals nothing:
   * it cannot be matched against a photo seen in Discover, nor turned into a link to the real photo.
   */
  blurredUrl(id: string) {
    const exp = (Math.floor(Date.now() / 1000 / HOUR) + 2) * HOUR, iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', blurKey(), iv);
    const body = Buffer.concat([c.update(`${id}.${exp}`, 'utf8'), c.final()]);
    return `/api/v1/media/blur/${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')}`;
  }
  /** The photo id behind a blur token, or null when it is forged or expired. */
  openBlur(token: string): string | null {
    try {
      const raw = Buffer.from(token, 'base64url');
      if (raw.length < 29) return null;
      const d = createDecipheriv('aes-256-gcm', blurKey(), raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      const [id, exp] = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8').split('.');
      return UUID.test(id ?? '') && Number(exp) > Date.now() / 1000 ? id! : null;
    } catch { return null; }
  }
  /** 24 pixels wide before blurring: enough for colour and shape, never a face. */
  async blurred(id: string) {
    return sharp(await this.read(id)).resize(24, 32, { fit: 'cover' }).blur(3).resize(240, 320, { kernel: 'cubic' }).jpeg({ quality: 60 }).toBuffer();
  }
}

@Controller('media')
export class MediaController {
  constructor(private readonly store: MediaStore) {}

  @Public() @Get('blur/:token')
  async blur(@Param('token') token: string, @Res() res: Response) {
    const id = this.store.openBlur(token);
    if (!id) throw fail(403, 'LINK_EXPIRED', 'This link has expired');
    const file = await this.store.blurred(id).catch(() => { throw fail(404, 'NOT_FOUND', 'File not found'); });
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(file);
  }

  @Public() @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @Query('exp') exp: unknown, @Query('sig') sig: unknown, @Res() res: Response) {
    if (!this.store.isValid(id, String(exp ?? ''), String(sig ?? ''))) throw fail(403, 'LINK_EXPIRED', 'This link has expired');
    const { file, type } = await this.store.readAny(id).catch(() => { throw fail(404, 'NOT_FOUND', 'File not found'); });
    res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=3600', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(file);
  }
}
