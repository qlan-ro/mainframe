import { vi } from 'vitest';
import {
  type CloudApi,
  type CloudComment,
  type CloudIssue,
  type CloudMember,
  type CloudProject,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import type { InvitationLinks } from '../invitation-links';

export const ownerProject: CloudProject = {
  id: 'proj-northwind',
  name: 'Northwind',
  membershipId: 'mem-james',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};

export const memberProject: CloudProject = {
  id: 'proj-northwind',
  name: 'Northwind',
  membershipId: 'mem-olivia',
  role: 'member',
  coordinatorName: null,
  coordinatorRevision: 0,
};

export const jamesMember: CloudMember = {
  id: 'user-james',
  email: 'james@example.com',
  name: 'James',
  membershipId: 'mem-james',
  role: 'owner',
};

export const oliviaMember: CloudMember = {
  id: 'user-olivia',
  email: 'olivia@example.com',
  name: 'Olivia',
  membershipId: 'mem-olivia',
  role: 'member',
};

export const pendingLink = { id: 'inv-1', expiresAt: '2026-12-30T12:00:00Z' };
export const invitationUrl = 'mainframe://invite#one-time-secret';

export function createMockLinks(overrides: Partial<InvitationLinks> = {}): InvitationLinks {
  return {
    list: vi.fn().mockResolvedValue([pendingLink]),
    create: vi.fn().mockResolvedValue({ ...pendingLink, url: invitationUrl }),
    withdraw: vi.fn().mockResolvedValue(null),
    preview: vi.fn().mockResolvedValue({ inviter: 'James', project: 'Northwind', expiresAt: pendingLink.expiresAt }),
    accept: vi.fn().mockResolvedValue(memberProject),
    ...overrides,
  };
}

export const sampleIssue: CloudIssue = {
  id: 'iss-1',
  projectId: 'proj-northwind',
  title: 'Finalize launch brief',
  description: 'Check dates and pricing',
  status: 'open',
  assigneeId: 'mem-olivia',
  revision: 2,
  authorId: 'mem-james',
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T11:00:00Z',
};

export const sampleComment: CloudComment = {
  id: 'com-1',
  issueId: 'iss-1',
  authorId: 'mem-olivia',
  body: 'Looks good to me.',
  createdAt: '2026-12-18T12:00:00Z',
};

export function createMockCloudApi(overrides: Partial<CloudApi> = {}): CloudApi {
  return {
    me: vi.fn(),
    workspace: vi.fn(),
    projects: vi.fn().mockResolvedValue([ownerProject]),
    promote: vi.fn().mockResolvedValue(ownerProject),
    project: vi.fn().mockResolvedValue(ownerProject),
    deleteProject: vi.fn().mockResolvedValue(null),
    members: vi.fn().mockResolvedValue([jamesMember, oliviaMember]),
    transfer: vi.fn().mockResolvedValue({ ...ownerProject, role: 'member' }),
    remove: vi.fn().mockResolvedValue(null),
    invitations: vi.fn().mockResolvedValue([]),
    pending: vi.fn().mockResolvedValue([]),
    invite: vi.fn(),
    revoke: vi.fn().mockResolvedValue(null),
    accept: vi.fn().mockResolvedValue(memberProject),
    decline: vi.fn().mockResolvedValue(null),
    issues: vi.fn().mockResolvedValue([sampleIssue]),
    issue: vi.fn().mockResolvedValue(sampleIssue),
    createIssue: vi.fn().mockResolvedValue(sampleIssue),
    updateIssue: vi.fn().mockResolvedValue({ ...sampleIssue, revision: 3 }),
    comments: vi.fn().mockResolvedValue([sampleComment]),
    comment: vi.fn().mockResolvedValue(sampleComment),
    ...overrides,
  };
}
