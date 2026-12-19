import { cloudRequester, createCloudApi, type CloudTransport } from './cloud';

export type CloudShare = {
  id: string;
  projectId: string;
  sourceId: string;
  ownerId: string;
  revision: number;
  audience: 'project' | 'selected';
  membershipIds?: string[];
  createdAt: string;
};
export type CloudShareDetail = CloudShare & { viewerMembershipId: string };
export type CloudShareAudience =
  { audience: 'project'; membershipIds?: never } | { audience: 'selected'; membershipIds: string[] };
export type NewCloudShare = CloudShareAudience & { requestId: string; sourceId: string };
export type CloudSharePatch = CloudShareAudience & { revision: number };

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

export function createCloudSharesApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const cloud = createCloudApi(transport);
  const shares = `/v1/projects/${key(projectId)}/shares`;
  const share = (id: string) => `${shares}/${key(id)}`;
  return {
    members: () => cloud.members(projectId),
    list: () => request<CloudShare[]>(shares),
    get: (id: string) => request<CloudShareDetail>(share(id)),
    create: ({ requestId, sourceId, audience, membershipIds }: NewCloudShare) => {
      if (!/^branch_[A-Za-z0-9_-]{21,64}$/.test(sourceId)) throw new Error('Use a branch ID from the worker.');
      return request<CloudShare>(shares, 'POST', { requestId, sourceId, audience, membershipIds });
    },
    update: (id: string, { revision, audience, membershipIds }: CloudSharePatch) =>
      request<CloudShare>(share(id), 'PATCH', { revision, audience, membershipIds }),
    revoke: (id: string) => request<null>(share(id), 'DELETE'),
  };
}

export type CloudSharesApi = ReturnType<typeof createCloudSharesApi>;
