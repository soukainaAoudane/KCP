import { z } from 'zod';
import {
  HANDOVER_PARTICIPANT_ROLES,
  HANDOVER_REASONS,
  HANDOVER_STATUSES,
  ITEM_STATUSES,
  KNOWLEDGE_VISIBILITIES,
  LOCALES,
  MEMBERSHIP_STATUSES,
  ORG_ROLES,
  ORG_TYPES,
  PRIORITIES,
} from './enums.js';

/* ---------- primitives ---------- */
export const idSchema = z.string().uuid('Identifiant invalide');
export const emailSchema = z.string().trim().toLowerCase().email('Adresse e-mail invalide').max(254);
export const passwordSchema = z
  .string()
  .min(12, 'Le mot de passe doit contenir au moins 12 caractères')
  .max(128, 'Le mot de passe est trop long')
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: 'Le mot de passe doit contenir des lettres et des chiffres',
  });
const queryBoolean = z.enum(['true', 'false']).transform((value) => value === 'true');
const optionalDate = z.coerce.date().optional();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/* ---------- auth & profile ---------- */
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nom trop court').max(100),
  email: emailSchema,
  password: passwordSchema,
});
export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  locale: z.enum(LOCALES).optional(),
});

/* ---------- organizations, members, invitations ---------- */
export const orgSettingsSchema = z.object({
  reminderDays: z.number().int().min(1).max(30).default(3),
});
export const createOrgSchema = z.object({
  name: z.string().trim().min(2, 'Nom trop court').max(120),
  type: z.enum(ORG_TYPES),
});
export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  settings: orgSettingsSchema.partial().optional(),
});
export const inviteSchema = z.object({
  email: emailSchema,
  roles: z.array(z.enum(ORG_ROLES)).min(1).max(5),
});
export const acceptInvitationSchema = z.object({ token: z.string().min(20).max(200) });
export const updateMemberSchema = z
  .object({
    roles: z.array(z.enum(ORG_ROLES)).min(1).max(5).optional(),
    status: z.enum(MEMBERSHIP_STATUSES).optional(),
  })
  .refine((value) => value.roles !== undefined || value.status !== undefined, {
    message: 'Aucune modification fournie',
  });

/* ---------- knowledge ---------- */
const tagsSchema = z.array(z.string().trim().min(1).max(30)).max(10);
export const createKnowledgeSchema = z.object({
  title: z.string().trim().min(3, 'Titre trop court').max(200),
  description: z.string().max(20000).default(''),
  categoryId: idSchema,
  priority: z.enum(PRIORITIES).default('MEDIUM'),
  ownerId: idSchema.optional(),
  tags: tagsSchema.default([]),
  visibility: z.enum(KNOWLEDGE_VISIBILITIES).default('ORGANIZATION'),
});
export const updateKnowledgeSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().max(20000).optional(),
  categoryId: idSchema.optional(),
  priority: z.enum(PRIORITIES).optional(),
  ownerId: idSchema.optional(),
  tags: tagsSchema.optional(),
  visibility: z.enum(KNOWLEDGE_VISIBILITIES).optional(),
  changeSummary: z.string().trim().max(300).optional(),
});
export const listKnowledgeQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(200).optional(),
  categoryId: idSchema.optional(),
  tag: z.string().trim().max(30).optional(),
  priority: z.enum(PRIORITIES).optional(),
  ownerId: idSchema.optional(),
  archived: queryBoolean.default('false'),
  sort: z.enum(['updatedAt', 'createdAt', 'title', 'priority']).default('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export const createCategorySchema = z.object({ name: z.string().trim().min(2).max(80) });
export const updateCategorySchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  archived: z.boolean().optional(),
});

/* ---------- handovers ---------- */
export const createHandoverSchema = z
  .object({
    title: z.string().trim().min(3, 'Titre trop court').max(200),
    description: z.string().max(5000).default(''),
    reason: z.enum(HANDOVER_REASONS),
    priority: z.enum(PRIORITIES).default('MEDIUM'),
    startDate: optionalDate,
    deadline: z.coerce.date(),
    templateId: idSchema.optional(),
    transmitterIds: z.array(idSchema).min(1, 'Au moins un transmetteur').max(20),
    successorIds: z.array(idSchema).min(1, 'Au moins un successeur').max(20),
    supervisorIds: z.array(idSchema).max(20).default([]),
  })
  .refine((v) => !v.startDate || v.deadline >= v.startDate, {
    message: 'L’échéance doit suivre la date de début',
    path: ['deadline'],
  })
  .refine((v) => !v.transmitterIds.some((id) => v.successorIds.includes(id)), {
    message: 'Une même personne ne peut pas être transmetteur et successeur',
    path: ['successorIds'],
  });
export const updateHandoverSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().max(5000).optional(),
  reason: z.enum(HANDOVER_REASONS).optional(),
  priority: z.enum(PRIORITIES).optional(),
  startDate: z.coerce.date().nullable().optional(),
  deadline: z.coerce.date().optional(),
});
export const participantSchema = z.object({
  userId: idSchema,
  role: z.enum(HANDOVER_PARTICIPANT_ROLES),
});
export const completeHandoverSchema = z.object({
  exception: z
    .object({ reason: z.string().trim().min(20, 'Justification trop courte (20 caractères min.)').max(2000) })
    .optional(),
});
export const cancelHandoverSchema = z.object({ reason: z.string().trim().max(500).optional() });
export const listHandoversQuerySchema = paginationSchema.extend({
  status: z.enum(HANDOVER_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  participantId: idSchema.optional(),
  q: z.string().trim().max(200).optional(),
  deadlineFrom: z.coerce.date().optional(),
  deadlineTo: z.coerce.date().optional(),
});

/* ---------- items & comments ---------- */
export const createItemSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().max(5000).optional(),
  category: z.string().trim().min(1).max(120),
  isMandatory: z.boolean().default(true),
  assigneeId: idSchema.nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  knowledgeEntryId: idSchema.nullable().optional(),
});
export const updateItemSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().max(5000).nullable().optional(),
  category: z.string().trim().min(1).max(120).optional(),
  isMandatory: z.boolean().optional(),
  assigneeId: idSchema.nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  knowledgeEntryId: idSchema.nullable().optional(),
  content: z.string().max(20000).nullable().optional(),
});
export const transitionSchema = z.object({
  to: z.enum(ITEM_STATUSES),
  comment: z.string().trim().max(5000).optional(),
  blockedReason: z.string().trim().max(500).optional(),
});
export const commentSchema = z.object({ body: z.string().trim().min(1, 'Commentaire vide').max(5000) });
export const listItemsQuerySchema = paginationSchema.extend({
  status: z.enum(ITEM_STATUSES).optional(),
  assigneeId: idSchema.optional(),
  category: z.string().trim().max(120).optional(),
  handoverId: idSchema.optional(),
  dueBefore: z.coerce.date().optional(),
  overdue: queryBoolean.optional(),
});

/* ---------- notifications, audit ---------- */
export const listNotificationsQuerySchema = paginationSchema.extend({
  unread: queryBoolean.optional(),
});
export const listAuditQuerySchema = paginationSchema.extend({
  action: z.string().trim().max(80).optional(),
  objectType: z.string().trim().max(80).optional(),
  actorId: idSchema.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export const changePlanSchema = z.object({ planCode: z.enum(['STARTER', 'TEAM', 'BUSINESS']) });

/* ---------- templates ---------- */
export const createTemplateSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(3).max(200),
        description: z.string().max(2000).optional(),
        category: z.string().trim().min(1).max(120),
        isMandatory: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(100),
});
