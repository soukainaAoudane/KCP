import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  canAddHandoverItem,
  canManageHandover,
  canSeeAllHandovers,
  canViewHandover,
  hasPermission,
} from '../src/permissions.js';
import { ORG_ROLES } from '../src/enums.js';

describe('permission matrix', () => {
  it('only knows real roles', () => {
    for (const roles of Object.values(PERMISSIONS)) {
      for (const role of roles) expect(ORG_ROLES).toContain(role);
    }
  });
  it('org admins hold every permission', () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) {
      expect(hasPermission(['ORG_ADMIN'], p)).toBe(true);
    }
  });
  it('collaborators are read-only', () => {
    expect(hasPermission(['COLLABORATOR'], 'knowledge.read')).toBe(true);
    expect(hasPermission(['COLLABORATOR'], 'knowledge.write')).toBe(false);
    expect(hasPermission(['COLLABORATOR'], 'handover.create')).toBe(false);
    expect(hasPermission(['COLLABORATOR'], 'audit.read')).toBe(false);
    expect(hasPermission(['COLLABORATOR'], 'member.invite')).toBe(false);
  });
  it('successors cannot write knowledge or manage members', () => {
    expect(hasPermission(['SUCCESSOR'], 'knowledge.write')).toBe(false);
    expect(hasPermission(['SUCCESSOR'], 'member.manage')).toBe(false);
  });
  it('multiple roles combine (union of permissions)', () => {
    expect(hasPermission(['COLLABORATOR', 'TRANSMITTER'], 'knowledge.write')).toBe(true);
  });
  it('only admins change organization settings and member roles', () => {
    expect(hasPermission(['MANAGER'], 'org.update')).toBe(false);
    expect(hasPermission(['MANAGER'], 'member.manage')).toBe(false);
    expect(hasPermission(['MANAGER'], 'member.invite')).toBe(true);
  });
  it('an empty role list has no permission', () => {
    expect(hasPermission([], 'knowledge.read')).toBe(false);
  });
});

describe('handover-contextual permissions', () => {
  it('managers see and manage everything', () => {
    expect(canSeeAllHandovers(['MANAGER'])).toBe(true);
    expect(canManageHandover(['ORG_ADMIN'], [])).toBe(true);
  });
  it('plain members only see handovers they participate in', () => {
    expect(canSeeAllHandovers(['TRANSMITTER'])).toBe(false);
    expect(canViewHandover(['TRANSMITTER'], [])).toBe(false);
    expect(canViewHandover(['COLLABORATOR'], ['SUCCESSOR'])).toBe(true);
  });
  it('a supervisor participant can manage; transmitters and successors cannot', () => {
    expect(canManageHandover(['COLLABORATOR'], ['SUPERVISOR'])).toBe(true);
    expect(canManageHandover(['TRANSMITTER'], ['TRANSMITTER'])).toBe(false);
    expect(canManageHandover(['SUCCESSOR'], ['SUCCESSOR'])).toBe(false);
  });
  it('transmitters may add items, successors may not', () => {
    expect(canAddHandoverItem(['COLLABORATOR'], ['TRANSMITTER'])).toBe(true);
    expect(canAddHandoverItem(['COLLABORATOR'], ['SUCCESSOR'])).toBe(false);
  });
});
