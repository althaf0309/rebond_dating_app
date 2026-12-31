import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import type { KycCheck } from '@prisma/client';
import type { KycState } from '@app/shared';
import { config } from '../config';

/** The person's KYC as they see it: the latest attempt, with only the PAN's last 4 characters. */
export const kycState = (last: KycCheck | null): KycState => (last
  ? {
    status: last.status, rejectReason: last.rejectReason as KycState['rejectReason'], panLast4: last.panLast4, name: last.name,
    aadhaarLinked: last.checkAadhaar === 'Y' ? true : last.checkAadhaar === 'R' ? false : null,
  }
  : { status: 'NONE', rejectReason: null, panLast4: null, name: null, aadhaarLinked: null });

/** One root secret, split into separate keys so encryption and lookup never share one. */
const root = () => config.KYC_SECRET ?? createHash('sha256').update(`kyc-dev.${config.MEDIA_SECRET}`).digest('hex');
const key = (use: string) => createHash('sha256').update(`kyc-${use}.${root()}`).digest();

/** Finds the same PAN on another account without decrypting anything. */
export const panHash = (pan: string) => createHmac('sha256', key('hash')).update(pan).digest('hex');

/** AES-256-GCM with a fresh IV: "v1." then IV, tag and ciphertext in base64url. */
export function sealPan(pan: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key('enc'), iv);
  const body = Buffer.concat([c.update(pan, 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')}`;
}

export function openPan(sealed: string) {
  const raw = Buffer.from(sealed.replace(/^v1\./, ''), 'base64url');
  const d = createDecipheriv('aes-256-gcm', key('enc'), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
