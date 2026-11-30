import { DEFAULT_TEMPLATES } from '@kcp/shared';
import type { PrismaClient } from '@prisma/client';

export const PLAN_DEFS = [
  { code: 'STARTER' as const, name: 'Starter', maxMembers: 10, maxStorageMb: 500,
    features: { reports: true, customTemplates: false, auditExport: false } },
  { code: 'TEAM' as const, name: 'Team', maxMembers: 50, maxStorageMb: 5_000,
    features: { reports: true, customTemplates: true, auditExport: false } },
  { code: 'BUSINESS' as const, name: 'Business', maxMembers: 500, maxStorageMb: 50_000,
    features: { reports: true, customTemplates: true, auditExport: true } },
];

/**
 * Reference data required by the application itself (NOT demo data): subscription plans (demo
 * limits, no billing) and the two default handover templates. Idempotent.
 */
export async function ensureReferenceData(db: PrismaClient): Promise<{ plans: number; templates: number }> {
  for (const plan of PLAN_DEFS) {
    await db.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: { name: plan.name, maxMembers: plan.maxMembers, maxStorageMb: plan.maxStorageMb, features: plan.features },
      create: { ...plan, isDemo: true },
    });
  }
  let created = 0;
  for (const def of DEFAULT_TEMPLATES) {
    const existing = await db.handoverTemplate.findFirst({ where: { organizationId: null, key: def.key } });
    if (existing) continue;
    await db.handoverTemplate.create({
      data: {
        organizationId: null, key: def.key, name: def.name, description: def.description, orgType: def.orgType,
        items: {
          create: def.items.map((item, position) => ({
            title: item.title, description: item.description, category: item.category,
            isMandatory: item.isMandatory, position,
          })),
        },
      },
    });
    created += 1;
  }
  return { plans: PLAN_DEFS.length, templates: created };
}
