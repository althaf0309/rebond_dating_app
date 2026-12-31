/**
 * Creates a dashboard account, or resets its password and authenticator:
 *   npm run admin:create -- you@example.com "Your Name" OWNER
 * Roles: OWNER (can also manage the team), ADMIN or MODERATOR. Prints the password and authenticator key once.
 */
import '../src/config';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { hashPassword, newTotpSecret } from '../src/admin/admin-auth';

const [email = '', name = '', role = ''] = process.argv.slice(2);
if (!/^\S+@\S+$/.test(email) || !name || !['OWNER', 'ADMIN', 'MODERATOR'].includes(role)) {
  console.error('Usage: npm run admin:create -- you@example.com "Your Name" OWNER|ADMIN|MODERATOR');
  process.exit(1);
}
const db = new PrismaClient();
void (async () => {
  const password = randomBytes(12).toString('base64url'), totpSecret = newTotpSecret(), key = email.toLowerCase();
  const data = { name, role: role as 'OWNER' | 'ADMIN' | 'MODERATOR', totpSecret, lastTotpStep: 0, disabledAt: null, passwordHash: await hashPassword(password) };
  const admin = await db.adminUser.upsert({ where: { email: key }, create: { email: key, ...data }, update: data });
  await db.adminSession.deleteMany({ where: { adminId: admin.id } });
  console.log(`Email:             ${key}\nPassword:          ${password}\nAuthenticator key: ${totpSecret}\n`);
  console.log('Add the key to an authenticator app (time-based, 6 digits). Neither is shown again.');
})().finally(() => db.$disconnect());
