import type { Db, Json } from './prisma.js';

export interface ActivityInput {
  organizationId: string;
  actorId?: string | null;
  action: string;
  objectType: string;
  objectId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Append-only audit trail (database triggers forbid UPDATE/DELETE on ActivityLog). */
export async function logActivity(db: Db, input: ActivityInput): Promise<void> {
  await db.activityLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId ?? null,
      action: input.action,
      objectType: input.objectType,
      objectId: input.objectId ?? null,
      ...(input.metadata ? { metadata: input.metadata as Json } : {}),
    },
  });
}
