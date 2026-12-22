export interface CloudRequest {
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}
export type CloudTransport = (request: CloudRequest) => Promise<{ status: number; body: unknown }>;
export type CloudProfile = { id: string; name: string };
type Membership = { membershipId: string; role: 'owner' | 'member' };
export type CloudProject = Membership & {
  id: string;
  name: string;
  /** The name every member's coordinator uses, once the owner replaced the default. */
  coordinatorName: string | null;
  /** Grows with each replacement, so a member's worker knows to start a new conversation. */
  coordinatorRevision: number;
};
export type CloudCoordinator = { name: string | null; revision: number };
export type CloudMember = Membership & CloudProfile;
export type CloudInvitation = {
  id: string;
  projectId: string;
  projectName: string;
  inviterName: string;
  expiresAt: string;
};
type IssueFields = {
  title: string;
  description: string;
  status: 'open' | 'in_progress' | 'done';
  assigneeId: string | null;
};
export type CloudIssue = IssueFields & {
  id: string;
  projectId: string;
  revision: number;
  authorId: string;
  createdAt: string;
  updatedAt: string;
};
export type CloudComment = { id: string; issueId: string; authorId: string; body: string; createdAt: string };
type NewIssue = { title: string; description?: string; assigneeId?: string | null; requestId: string };
type IssueUpdate = Partial<IssueFields> & { revision: number };

export type CloudWorkspace = { projects: CloudProject[]; issues: CloudIssue[] };

export class CloudError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CloudError';
  }
}

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}
function project(id: string) {
  return `/v1/projects/${key(id)}`;
}
function issue(id: string, item: string) {
  return `${project(id)}/issues/${key(item)}`;
}

export function cloudRequester(transport: CloudTransport) {
  return async function request<T>(path: string, method: CloudRequest['method'] = 'GET', body?: unknown) {
    const res = await transport({ path, method, ...(body === undefined ? {} : { body }) });
    const result = res.body;
    if (!result || typeof result !== 'object')
      throw new CloudError(res.status, 'invalid_response', 'Couldn’t read the Cloud response.');
    if (res.status >= 200 && res.status < 300 && 'data' in result) return result.data as T;
    const code = 'code' in result && typeof result.code === 'string' ? result.code : 'unexpected_response';
    const message = 'error' in result && typeof result.error === 'string' ? result.error : 'Cloud request failed.';
    throw new CloudError(res.status, code, message);
  };
}

export function createCloudApi(transport: CloudTransport) {
  const request = cloudRequester(transport);
  return {
    workspace: () => request<CloudWorkspace>('/v1/workspace'),
    me: () => request<CloudProfile>('/v1/me'),
    projects: () => request<CloudProject[]>('/v1/projects'),
    promote: ({ id, name }: { id: string; name: string }) =>
      request<CloudProject>('/v1/projects', 'POST', { id, name }),
    project: (id: string) => request<CloudProject>(project(id)),
    deleteProject: (id: string) => request<null>(project(id), 'DELETE'),
    coordinator: (id: string) => request<CloudCoordinator>(`${project(id)}/coordinator`),
    replaceCoordinator: (id: string, name: string, revision: number) =>
      request<CloudCoordinator>(`${project(id)}/coordinator`, 'PUT', { name, revision }),
    members: (id: string) => request<CloudMember[]>(`${project(id)}/members`),
    transfer: (id: string, membershipId: string) =>
      request<CloudProject>(`${project(id)}/transfer`, 'POST', { membershipId }),
    remove: (id: string, member: string) => request<null>(`${project(id)}/members/${key(member)}`, 'DELETE'),
    previewInvitation: (link: string) => request<CloudInvitation>('/v1/invitations/preview', 'POST', { link }),
    pending: (id: string) => request<CloudInvitation[]>(`${project(id)}/invitations`),
    invite: (id: string) => request<CloudInvitation & { link: string }>(`${project(id)}/invitations`, 'POST', {}),
    revoke: (id: string, invitation: string) =>
      request<null>(`${project(id)}/invitations/${key(invitation)}`, 'DELETE'),
    accept: (link: string) => request<CloudProject>('/v1/invitations/accept', 'POST', { link }),
    decline: (link: string) => request<null>('/v1/invitations/decline', 'POST', { link }),
    issues: (id: string) => request<CloudIssue[]>(`${project(id)}/issues`),
    issue: (id: string, item: string) => request<CloudIssue>(issue(id, item)),
    createIssue: (id: string, body: NewIssue) => request<CloudIssue>(`${project(id)}/issues`, 'POST', body),
    updateIssue: (id: string, item: string, body: IssueUpdate) => request<CloudIssue>(issue(id, item), 'PATCH', body),
    comments: (id: string, item: string) => request<CloudComment[]>(`${issue(id, item)}/comments`),
    comment: (id: string, item: string, body: string, requestId: string) =>
      request<CloudComment>(`${issue(id, item)}/comments`, 'POST', { body, requestId }),
  };
}
export type CloudApi = ReturnType<typeof createCloudApi>;
