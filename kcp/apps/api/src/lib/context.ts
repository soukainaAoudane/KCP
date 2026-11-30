import type { OrgRole, OrgType } from '@kcp/shared';
import type { Env } from '../config/env.js';
import type { Mailer } from '../mail/mailer.js';
import type { StorageProvider } from '../storage/storage.js';

/** Dependencies injected into the app (replaceable in tests). */
export interface AppContext {
  env: Env;
  mailer: Mailer;
  storage: StorageProvider;
}

export interface AuthInfo {
  sessionId: string;
  user: { id: string; email: string; name: string; locale: string; isPlatformAdmin: boolean };
}

/** Resolved from the URL (never from the body) by the tenant middleware. */
export interface TenantInfo {
  orgId: string;
  orgType: OrgType;
  planId: string;
  membershipId: string;
  roles: OrgRole[];
}
