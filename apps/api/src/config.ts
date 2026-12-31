import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  OTP_SECRET: z.string().min(32),
  MEDIA_SECRET: z.string().min(32),
  /**
   * Encrypts PAN numbers from KYC. Keep it apart from the other secrets and never change it once
   * PANs are stored (they could no longer be read). Outside production it falls back to one
   * derived from MEDIA_SECRET.
   */
  KYC_SECRET: z.string().min(32).optional(),
  OTP_PROVIDER: z.enum(['dev']),
  CORS_ORIGINS: z.string().default('').transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  UPLOAD_DIR: z.string().default('uploads'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Both set: real payments through Razorpay. Neither: a test checkout, refused in production. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  /** The secret set on the Razorpay webhook (Dashboard > Webhooks). Without it the webhook is off. */
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /**
   * RazorpayX payouts of call earnings. On when the account number is set. Keys default to the
   * Razorpay ones (existing Razorpay merchants use the same keys for RazorpayX).
   */
  RAZORPAYX_ACCOUNT_NUMBER: z.string().regex(/^[0-9A-Za-z]{6,40}$/).optional(),
  RAZORPAYX_KEY_ID: z.string().optional(),
  RAZORPAYX_KEY_SECRET: z.string().optional(),
  /** Secret on the RazorpayX webhook (RazorpayX Dashboard > Developer Controls > Webhooks). */
  RAZORPAYX_WEBHOOK_SECRET: z.string().optional(),
  /** Sent without review up to this much a person in 24 hours, after their first payout was reviewed. 0: always review. */
  AUTO_PAYOUT_MAX_INR: z.coerce.number().int().min(0).default(5000),
  /**
   * TDS on withdrawals of call earnings. The defaults follow section 194-O (section 393(1),
   * Table Sl. 8(v) of the Income-tax Act 2025): 0.1%, nothing deducted until a person's
   * withdrawals in the financial year pass ₹5 lakh. Which section applies to call earnings is
   * for your CA to confirm (194J would be TDS_RATE_BPS=1000, TDS_THRESHOLD_INR=50000).
   * The rate is in basis points: 10 is 0.1%.
   */
  TDS_SECTION: z.string().min(1).max(40).default('194-O'),
  TDS_RATE_BPS: z.coerce.number().int().min(0).max(10_000).default(10),
  TDS_THRESHOLD_INR: z.coerce.number().int().min(0).default(500_000),
  /** For a PAN that is not linked to Aadhaar (inoperative), which counts as no PAN: 5% under 194-O, with no threshold. */
  TDS_NO_PAN_RATE_BPS: z.coerce.number().int().min(0).max(10_000).default(500),
  /**
   * Cashfree Secure ID, to check each PAN against Income Tax records. Both keys set: on. The
   * server's IP must be whitelisted with Cashfree (Developers > IP Whitelisting) in sandbox and
   * production. CASHFREE_VERIFY_PUBLIC_KEY_PATH: only if you switched on Public Key (2FA)
   * authentication there; it adds a signature to every request.
   */
  CASHFREE_VERIFY_CLIENT_ID: z.string().optional(),
  CASHFREE_VERIFY_CLIENT_SECRET: z.string().optional(),
  CASHFREE_VERIFY_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  CASHFREE_VERIFY_PUBLIC_KEY_PATH: z.string().optional(),
  /** The app's URL scheme, where the phone checkout page sends people back to. */
  APP_SCHEME: z.string().regex(/^[a-z][a-z0-9+.-]*$/).default('datingapp'),
  /**
   * Calling-area avatars: OpenAI redraws each person's main photo as an illustration, with their
   * consent. Without a key, development draws a rough placeholder instead; production refuses.
   */
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_IMAGE_MODEL: z.string().min(1).default('gpt-image-2.6-sunburst'),
  /** Public STUN/TURN servers for calls, comma separated. Add a TURN server before launch. */
  ICE_SERVERS: z.string().default('stun:stun.l.google.com:19302'),
}).refine((c) => !(c.NODE_ENV === 'production' && c.OTP_PROVIDER === 'dev'), {
  message: 'OTP_PROVIDER=dev exposes login codes and cannot run in production',
}).refine((c) => !(c.NODE_ENV === 'production' && !c.KYC_SECRET), {
  message: 'Set KYC_SECRET (32+ random characters) to store PAN numbers in production',
}).refine((c) => !(c.NODE_ENV === 'production' && c.CASHFREE_VERIFY_CLIENT_ID && c.CASHFREE_VERIFY_ENV !== 'production'), {
  message: 'Set CASHFREE_VERIFY_ENV=production with production Cashfree keys: sandbox checks are not real',
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
}
export const config = parsed.data;
