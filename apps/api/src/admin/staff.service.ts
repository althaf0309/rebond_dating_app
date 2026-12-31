import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AdminUser } from '@prisma/client';
import type { StaffMember, StaffSecret, staffCreateSchema, staffUpdateSchema } from '@app/shared';
import type { z } from 'zod';
import { fail, lock, PrismaService } from '../common';
import { hashPassword, newTotpSecret, requireOwner } from './admin-auth';

const ISSUER = 'Dating app admin';
const member = (a: AdminUser): StaffMember => ({
  id: a.id, name: a.name, email: a.email, role: a.role, disabled: !!a.disabledAt, createdAt: a.createdAt.toISOString(), lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
});

/**
 * Staff accounts for the dashboard, managed by owners. A new account, or a reset, gets a fresh
 * password and authenticator key that are shown once and stored only as a hash and a secret.
 * Nobody changes their own role or access, and the last owner can never be removed.
 */
@Injectable()
export class StaffService {
  constructor(private readonly db: PrismaService) {}

  private async secret(a: AdminUser, owner: AdminUser, action: string): Promise<StaffSecret> {
    const password = randomBytes(12).toString('base64url'), key = newTotpSecret();
    const fresh = await this.db.$transaction(async (tx) => {
      const u = await tx.adminUser.update({ where: { id: a.id }, data: { passwordHash: await hashPassword(password), totpSecret: key, lastTotpStep: 0 } });
      await tx.adminSession.deleteMany({ where: { adminId: a.id } });
      await tx.auditLog.create({ data: { adminId: owner.id, action, targetId: a.id, details: { email: a.email, role: a.role } } });
      return u;
    });
    const label = encodeURIComponent(`${ISSUER}:${a.email}`);
    return { member: member(fresh), password, authenticatorKey: key, otpauthUrl: `otpauth://totp/${label}?secret=${key}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=30` };
  }

  async list(owner: AdminUser): Promise<StaffMember[]> {
    requireOwner(owner);
    const rows = await this.db.adminUser.findMany({ orderBy: [{ disabledAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'asc' }] });
    return rows.map(member);
  }

  async create(owner: AdminUser, b: z.output<typeof staffCreateSchema>): Promise<StaffSecret> {
    requireOwner(owner);
    if (await this.db.adminUser.findUnique({ where: { email: b.email } })) throw fail(409, 'STAFF_EXISTS', 'Someone on the team already uses this email');
    // Made with an unknown random password; secret() then sets the one shown to the owner.
    const a = await this.db.adminUser.create({
      data: { email: b.email, name: b.name, role: b.role, passwordHash: await hashPassword(randomBytes(24).toString('base64url')), totpSecret: newTotpSecret() },
    });
    return this.secret(a, owner, 'STAFF_ADDED');
  }

  async update(owner: AdminUser, id: string, b: z.output<typeof staffUpdateSchema>): Promise<StaffMember> {
    requireOwner(owner);
    if (id === owner.id) throw fail(409, 'STAFF_SELF', 'Ask another owner to change your own account');
    const a = await this.db.$transaction(async (tx) => {
      await lock(tx, 'staff-owners');
      // Checked again under the lock: another owner may have just demoted or disabled them.
      const self = await tx.adminUser.findUnique({ where: { id: owner.id } });
      if (self?.role !== 'OWNER' || self.disabledAt) throw fail(403, 'OWNER_ONLY', 'Only an owner can manage the team');
      const a = await tx.adminUser.findUnique({ where: { id } });
      if (!a) throw fail(404, 'NOT_FOUND', 'Staff member not found');
      const losesOwner = a.role === 'OWNER' && !a.disabledAt && ((b.role && b.role !== 'OWNER') || b.disabled === true);
      if (losesOwner && !(await tx.adminUser.count({ where: { role: 'OWNER', disabledAt: null, id: { not: id } } }))) {
        throw fail(409, 'LAST_OWNER', 'There must always be at least one owner');
      }
      const disabledAt = b.disabled === undefined ? a.disabledAt : b.disabled ? a.disabledAt ?? new Date() : null;
      const next = await tx.adminUser.update({ where: { id }, data: { role: b.role ?? a.role, disabledAt } });
      if (disabledAt) await tx.adminSession.deleteMany({ where: { adminId: id } });
      await tx.auditLog.create({ data: { adminId: owner.id, action: 'STAFF_CHANGED', targetId: id, details: { email: a.email, from: { role: a.role, disabled: !!a.disabledAt }, to: { role: next.role, disabled: !!next.disabledAt } } } });
      return next;
    });
    return member(a);
  }

  /** A new password and authenticator key, for someone who lost theirs. Signs them out everywhere. */
  async reset(owner: AdminUser, id: string): Promise<StaffSecret> {
    requireOwner(owner);
    if (id === owner.id) throw fail(409, 'STAFF_SELF', 'Ask another owner to reset your own sign-in');
    const a = await this.db.adminUser.findUnique({ where: { id } });
    if (!a) throw fail(404, 'NOT_FOUND', 'Staff member not found');
    return this.secret(a, owner, 'STAFF_RESET');
  }
}
