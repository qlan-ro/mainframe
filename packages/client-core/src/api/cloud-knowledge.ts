import { cloudRequester, type CloudTransport } from './cloud';
import { cloudId } from './cloud-path';

export type CloudKnowledgeEntry = { id: string; authorId: string; text: string; createdAt: string };
export type CloudKnowledge = {
  instructions: string;
  revision: number;
  authorId: string | null;
  updatedAt: string | null;
  entries: CloudKnowledgeEntry[];
};
export type CloudInstructionRevision = {
  revision: number;
  instructions: string;
  authorId: string;
  updatedAt: string;
};

export function createCloudKnowledgeApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${cloudId(projectId)}/knowledge`;
  return {
    get: () => request<CloudKnowledge>(base),
    revisions: () => request<CloudInstructionRevision[]>(`${base}/revisions`),
    save: ({ revision, instructions }: { revision: number; instructions: string }) =>
      request<CloudKnowledge>(`${base}/instructions`, 'PUT', { revision, instructions }),
    add: ({ text, requestId }: { text: string; requestId: string }) =>
      request<CloudKnowledge>(`${base}/entries`, 'POST', { text, requestId }),
    update: (id: string, previous: string, text: string) =>
      request<CloudKnowledge>(`${base}/entries/${cloudId(id)}`, 'PUT', { previous, text }),
    remove: (id: string) => request<CloudKnowledge>(`${base}/entries/${cloudId(id)}`, 'DELETE'),
  };
}

export type CloudKnowledgeApi = ReturnType<typeof createCloudKnowledgeApi>;
