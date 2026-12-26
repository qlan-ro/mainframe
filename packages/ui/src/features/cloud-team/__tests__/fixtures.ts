import { vi } from 'vitest';
import {
  type CloudApi,
  type CloudComment,
  type CloudInvitation,
  type CloudIssue,
  type CloudMember,
  type CloudProject,
  type CloudWorkspace,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudNotice } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';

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
  name: 'James',
  membershipId: 'mem-james',
  role: 'owner',
};

export const oliviaMember: CloudMember = {
  id: 'user-olivia',
  name: 'Olivia',
  membershipId: 'mem-olivia',
  role: 'member',
};

export const pendingLink: CloudInvitation = {
  id: 'inv-1',
  projectId: 'proj-northwind',
  projectName: 'Northwind',
  inviterName: 'James',
  inviter: { userId: 'user-james', membershipId: 'mem-james', publicKey: 'james-key' },
  expiresAt: '2026-12-30T12:00:00Z',
};
/** What Cloud knows of the link. The rest of `invitationUrl` never leaves the two devices. */
export const cloudLink = 'mainframe://invite#' + 'a'.repeat(43);
export const invitationUrl = cloudLink + '.' + 'b'.repeat(43);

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

/** What Cloud answers for the whole workspace. */
export const workspaceAnswer = (
  over: Partial<CloudWorkspace & { notices: CloudNotice[]; noticesCursor: number }> = {},
) => ({
  revision: 'r1',
  noticesCursor: 0,
  projectRevisions: {},
  notices: [],
  projects: [],
  issues: [],
  ...over,
});

export function createMockCloudApi(overrides: Partial<CloudApi> = {}): CloudApi {
  return {
    me: vi.fn(),
    workspace: vi.fn(),
    projects: vi.fn().mockResolvedValue([ownerProject]),
    promote: vi.fn().mockResolvedValue(ownerProject),
    project: vi.fn().mockResolvedValue(ownerProject),
    renameProject: vi.fn(),
    deleteProject: vi.fn().mockResolvedValue(null),
    members: vi.fn().mockResolvedValue([jamesMember, oliviaMember]),
    transfer: vi.fn().mockResolvedValue({ ...ownerProject, role: 'member' }),
    remove: vi.fn().mockResolvedValue(null),
    pending: vi.fn().mockResolvedValue([pendingLink]),
    previewInvitation: vi.fn().mockResolvedValue(pendingLink),
    invite: vi.fn().mockResolvedValue({ ...pendingLink, link: invitationUrl }),
    revoke: vi.fn().mockResolvedValue(null),
    accept: vi.fn().mockResolvedValue(memberProject),
    decline: vi.fn().mockResolvedValue(null),
    coordinator: vi.fn(),
    replaceCoordinator: vi.fn(),
    issues: vi.fn().mockResolvedValue([sampleIssue]),
    issue: vi.fn().mockResolvedValue(sampleIssue),
    createIssue: vi.fn().mockResolvedValue(sampleIssue),
    updateIssue: vi.fn().mockResolvedValue({ ...sampleIssue, revision: 3 }),
    comments: vi.fn().mockResolvedValue([sampleComment]),
    comment: vi.fn().mockResolvedValue(sampleComment),
    ...overrides,
  };
}
