import { cloudRequester, type CloudTransport } from './cloud';
import type { CloudShare, NewCloudShare } from './cloud-shares';

export type CloudWorker = {
  id: string;
  projectId: string;
  name: string;
  publicId: string;
  projectWide: boolean;
  retiredAt: string | null;
  workspaceId: string | null;
  revision: number;
  grantedMembershipIds?: string[];
};

export type CloudWorkerAccess = { ticket: string; workspaceId: string; expiresAt: string };
export type CloudWorkerShare = CloudShare & { workerId: string };
type Registration = { name: string; publicId: string; projectWide: boolean; requestId: string };
type WorkerEdit = { revision: number; requestId: string };
type GrantEdit = WorkerEdit & { membershipId: string; granted: boolean };

function validWorkerId(id: string) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

export function createCloudWorkersApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const project = `/v1/projects/${key(projectId)}`;
  const base = `${project}/workers`;
  const worker = (id: string) => `${base}/${key(id)}`;
  return {
    list: () => request<CloudWorker[]>(base),
    get: (id: string) => request<CloudWorker>(worker(id)),
    /** `renews` is the ticket the new one replaces, so that the connections it opened stay. */
    access: (id: string, renews?: string) =>
      request<CloudWorkerAccess>(`${worker(id)}/access`, 'POST', renews ? { renews } : {}),
    /** Ends the ticket's connections too, unless another ticket already `renewed` it. */
    release: (id: string, ticket: string, renewed = false) =>
      request<null>(`${worker(id)}/access/release`, 'POST', renewed ? { ticket, renewed } : { ticket }),
    register: ({ name, publicId, projectWide, requestId }: Registration) => {
      if (!validWorkerId(publicId) || /[/\\]/.test(name)) {
        throw new Error('Use a display name and a public worker ID.');
      }
      return request<CloudWorker>(base, 'POST', { name, publicId, projectWide, requestId });
    },
    setGrant: (id: string, { membershipId, granted, revision, requestId }: GrantEdit) =>
      request<CloudWorker>(`${worker(id)}/grants/${key(membershipId)}`, 'PUT', { granted, revision, requestId }),
    retire: (id: string, { revision, requestId }: WorkerEdit) =>
      request<CloudWorker>(`${worker(id)}/retire`, 'POST', { revision, requestId }),
    createShare: (workerId: string, { sourceId, requestId, audience, membershipIds, title }: NewCloudShare) => {
      if (!/^branch_[A-Za-z0-9_-]{21,64}$/.test(sourceId)) throw new Error('Use a branch ID from the worker.');
      if (!validWorkerId(workerId)) throw new Error('Choose a project worker.');
      return request<CloudWorkerShare>(`${project}/shares`, 'POST', {
        workerId,
        sourceId,
        requestId,
        audience,
        membershipIds,
        title,
      });
    },
  };
}

export type CloudWorkersApi = ReturnType<typeof createCloudWorkersApi>;
