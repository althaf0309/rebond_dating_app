import { constants, publicEncrypt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Injectable, Logger } from '@nestjs/common';
import { config } from '../config';

/** What Cashfree said about a PAN, or why it could not say. */
export type PanResult =
  | {
    ok: true; valid: boolean; ref: string | null; panStatus: string | null; registeredName: string | null;
    nameMatch: string | null; nameScore: number | null; aadhaar: string | null;
  }
  | { ok: false; error: string };

const str = (v: unknown) => (typeof v === 'string' && v.trim() && v !== '-' ? v.trim() : null);

/**
 * Cashfree Secure ID's Verify PAN (POST /verification/pan). It says whether the PAN exists and is
 * valid, the name registered with it, how well our name matches, and whether it is linked to
 * Aadhaar. Only the PAN and the name on the card are sent.
 */
@Injectable()
export class PanVerifier {
  private readonly log = new Logger('PanCheck');
  private key?: Buffer;

  enabled() { return !!(config.CASHFREE_VERIFY_CLIENT_ID && config.CASHFREE_VERIFY_CLIENT_SECRET); }

  /** Public Key (2FA) authentication: RSA-OAEP (SHA-1) of "clientId.unixSeconds", valid for 5 minutes. */
  private signature() {
    if (!config.CASHFREE_VERIFY_PUBLIC_KEY_PATH) return undefined;
    this.key ??= readFileSync(config.CASHFREE_VERIFY_PUBLIC_KEY_PATH);
    const data = Buffer.from(`${config.CASHFREE_VERIFY_CLIENT_ID}.${Math.floor(Date.now() / 1000)}`);
    return publicEncrypt({ key: this.key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, data).toString('base64');
  }

  async verify(pan: string, name: string): Promise<PanResult> {
    const base = config.CASHFREE_VERIFY_ENV === 'production' ? 'https://api.cashfree.com' : 'https://sandbox.cashfree.com';
    let res: Response;
    try {
      const sig = this.signature();
      res = await fetch(`${base}/verification/pan`, {
        method: 'POST', signal: AbortSignal.timeout(15_000),
        headers: {
          'content-type': 'application/json', 'x-api-version': '2022-10-26',
          'x-client-id': config.CASHFREE_VERIFY_CLIENT_ID!, 'x-client-secret': config.CASHFREE_VERIFY_CLIENT_SECRET!,
          ...(sig && { 'x-cf-signature': sig }),
        },
        body: JSON.stringify({ pan, name }),
      });
    } catch (e) {
      this.log.warn(`PAN check not done: ${(e as Error).message}`);
      return { ok: false, error: 'Cashfree did not answer' };
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      // 401/403: wrong keys or IP not whitelisted; 422: no balance. Those need you, so they are logged as errors.
      const why = `${res.status} ${str(body.code) ?? ''} ${str(body.message) ?? ''}`.trim();
      if (res.status === 429 || res.status >= 500) this.log.warn(`PAN check not done: ${why}`); else this.log.error(`PAN check refused: ${why}`);
      return { ok: false, error: `Cashfree: ${str(body.message) ?? `HTTP ${res.status}`}`.slice(0, 300) };
    }
    const score = Number(body.name_match_score);
    return {
      ok: true, valid: body.valid === true, ref: body.reference_id == null ? null : String(body.reference_id),
      panStatus: str(body.pan_status), registeredName: str(body.registered_name), nameMatch: str(body.name_match_result),
      nameScore: Number.isFinite(score) ? score : null, aadhaar: str(body.aadhaar_seeding_status),
    };
  }
}

/** Not a PAN the Income Tax Department holds as valid: rejected without a review. */
export const isInvalid = (r: PanResult) => r.ok && (!r.valid || (r.panStatus !== null && r.panStatus !== 'VALID'));

/** The columns a result is stored in. */
export const checkColumns = (r: PanResult, now = new Date()) => (r.ok
  ? {
    checkedAt: now, checkRef: r.ref, checkPanStatus: r.panStatus ?? (r.valid ? 'VALID' : 'INVALID'), checkName: r.registeredName,
    checkNameMatch: r.nameMatch, checkNameScore: r.nameScore, checkAadhaar: r.aadhaar, checkError: null,
  }
  : { checkedAt: now, checkError: r.error });
