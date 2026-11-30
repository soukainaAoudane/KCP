import type { ItemStatus, HandoverStatus, OrgRole, OrgType, ParticipantRoleName } from './types-base';

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }
export interface OrgSummary { id: string; name: string; slug: string; type: OrgType; roles: OrgRole[] }
export interface User { id: string; email: string; name: string; locale: string; isPlatformAdmin: boolean }

export interface OrgDetail {
  id: string; name: string; slug: string; type: OrgType;
  settings: { reminderDays: number };
  plan: { code: string; name: string; isDemo: boolean };
  myRoles: OrgRole[];
  permissions: Record<string, boolean>;
}
export interface Member { id: string; userId: string; name: string; email: string; roles: OrgRole[]; status: 'ACTIVE' | 'SUSPENDED'; joinedAt: string }
export interface Category { id: string; name: string; isSystem: boolean; archived: boolean }

export interface KnowledgeEntry {
  id: string; title: string; description: string; priority: string; visibility: string; tags: string[];
  version: number; archived: boolean; category: { id: string; name: string }; owner: { id: string; name: string };
  createdAt: string; updatedAt: string; attachmentCount: number; canEdit: boolean;
  attachments?: AttachmentInfo[]; warnings?: string[];
}
export interface AttachmentInfo { id: string; originalName: string; mimeType: string; sizeBytes: number; createdAt: string; canDelete?: boolean }

export interface Progress {
  total: number; toTransmit: number; inProgress: number; submitted: number; needsClarification: number;
  blocked: number; validated: number; mandatoryTotal: number; mandatoryValidated: number; percent: number; mandatoryPercent: number;
}
export interface HandoverRow {
  id: string; title: string; reason: string; status: HandoverStatus; priority: string; startDate: string | null;
  deadline: string; completedAt: string | null; progress: Progress;
  participants: { userId: string; name: string; role: ParticipantRoleName }[]; myRoles: ParticipantRoleName[];
}
export interface AllowedActions {
  update: boolean; start: boolean; submitReview: boolean; reopen: boolean; complete: boolean; cancel: boolean;
  manageParticipants: boolean; addItem: boolean; deleteItem: boolean;
}
export interface HandoverDetail {
  id: string; title: string; description: string; reason: string; status: HandoverStatus; priority: string;
  startDate: string | null; deadline: string; startedAt: string | null; completedAt: string | null;
  cancelledAt: string | null; cancelReason: string | null; createdAt: string;
  createdBy: { id: string; name: string } | null; template: { id: string; name: string } | null;
  participants: { id: string; userId: string; name: string; email: string; role: ParticipantRoleName }[];
  progress: Progress; exceptions: { id: string; reason: string; createdAt: string; recordedBy: { name: string } }[];
  myParticipantRoles: ParticipantRoleName[]; allowedActions: AllowedActions;
}
export interface AllowedTransition { to: ItemStatus; commentRequired: boolean; reasonRequired: boolean }
export interface ItemRow {
  id: string; handoverId: string; title: string; description: string | null; category: string; isMandatory: boolean;
  status: ItemStatus; blockedReason: string | null; assignee: { id: string; name: string } | null;
  dueDate: string | null; overdue: boolean; content: string | null; knowledgeEntry: { id: string; title: string } | null;
  attachmentCount: number; commentCount: number; submittedAt: string | null; validatedAt: string | null;
  allowedTransitions: AllowedTransition[]; canEditContent: boolean; canEditStructure: boolean;
  handover?: { id: string; title: string; status: HandoverStatus };
}
export interface ItemDetail extends ItemRow {
  comments: { id: string; kind: string; body: string; createdAt: string; author: { id: string; name: string } }[];
  attachments: AttachmentInfo[];
  events: { id: string; from: ItemStatus | null; to: ItemStatus; comment: string | null; createdAt: string; actor: { id: string; name: string } }[];
}
export interface NotificationRow { id: string; type: string; title: string; body: string; link: string | null; organizationId: string; read: boolean; createdAt: string }
