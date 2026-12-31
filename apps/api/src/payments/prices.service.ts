import { Injectable } from '@nestjs/common';
import type { AdminUser } from '@prisma/client';
import { SKU_IDS, SKUS } from '@app/shared';
import type { PriceRow, Prices, Sku, priceUpdateSchema } from '@app/shared';
import type { z } from 'zod';
import { fail, lock, PrismaService } from '../common';
import { requireOwner } from '../admin/admin-auth';

const isSku = (s: string): s is Sku => s in SKUS;

/**
 * Live prices. The catalog in packages/shared has the defaults; owners change them on the
 * dashboard and only the changed ones are stored. Read from the database every time (it is a
 * handful of rows), so every API instance charges the same price the moment it changes.
 */
@Injectable()
export class PricesService {
  constructor(private readonly db: PrismaService) {}

  async all(): Promise<Prices> {
    const rows = await this.db.price.findMany();
    return Object.fromEntries(SKU_IDS.map((sku) => [sku, rows.find((r) => r.sku === sku)?.priceInr ?? SKUS[sku].priceInr])) as Prices;
  }

  async of(sku: Sku) {
    return (await this.db.price.findUnique({ where: { sku } }))?.priceInr ?? SKUS[sku].priceInr;
  }

  /** Every item in catalog order, with its default and who last changed it. */
  async rows(): Promise<PriceRow[]> {
    const rows = await this.db.price.findMany();
    const names = new Map((await this.db.adminUser.findMany({ where: { id: { in: rows.map((r) => r.updatedBy) } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
    return SKU_IDS.map((sku) => {
      const r = rows.find((x) => x.sku === sku);
      return { sku, priceInr: r?.priceInr ?? SKUS[sku].priceInr, defaultInr: SKUS[sku].priceInr, updatedAt: r?.updatedAt.toISOString() ?? null, updatedBy: r ? names.get(r.updatedBy) ?? 'Removed staff member' : null };
    });
  }

  /**
   * Owners only. Items set back to their default lose their row, so they follow the catalog again.
   * Orders already started keep the amount they were made at.
   */
  async update(owner: AdminUser, b: z.output<typeof priceUpdateSchema>): Promise<PriceRow[]> {
    requireOwner(owner);
    await this.db.$transaction(async (tx) => {
      await lock(tx, 'prices');
      const current = new Map((await tx.price.findMany()).map((r) => [r.sku, r.priceInr]));
      const changes: { sku: Sku; from: number; to: number }[] = [];
      for (const [sku, to] of Object.entries(b.prices)) {
        if (!isSku(sku) || to === undefined) continue;
        const from = current.get(sku) ?? SKUS[sku].priceInr;
        if (from !== to) changes.push({ sku, from, to });
      }
      if (!changes.length) throw fail(409, 'NOTHING_CHANGED', 'Those are already the prices');
      for (const c of changes) {
        if (c.to === SKUS[c.sku].priceInr) await tx.price.deleteMany({ where: { sku: c.sku } });
        else await tx.price.upsert({ where: { sku: c.sku }, create: { sku: c.sku, priceInr: c.to, updatedBy: owner.id }, update: { priceInr: c.to, updatedBy: owner.id } });
      }
      // Prices have no target of their own; the owner who changed them stands in.
      await tx.auditLog.create({ data: { adminId: owner.id, action: 'PRICES_CHANGED', targetId: owner.id, details: { changes, note: b.note } } });
    });
    return this.rows();
  }
}
