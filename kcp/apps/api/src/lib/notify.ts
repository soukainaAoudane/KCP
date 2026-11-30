import type { NotificationType } from '@kcp/shared';
import type { Db } from './prisma.js';

export interface NotificationInput {
  userId: string;
  organizationId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  dedupeKey?: string;
}

/** In-app notifications. E-mail delivery is intentionally limited to invitations and password reset. */
export async function notify(db: Db, inputs: NotificationInput[]): Promise<void> {
  if (inputs.length === 0) return;
  await db.notification.createMany({
    data: inputs.map((n) => ({
      userId: n.userId,
      organizationId: n.organizationId,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link ?? null,
      dedupeKey: n.dedupeKey ?? null,
    })),
    skipDuplicates: true,
  });
}

export const uniqueIds = (ids: (string | null | undefined)[], exclude?: string): string[] => [
  ...new Set(ids.filter((id): id is string => !!id && id !== exclude)),
];
