import { cloudRequester, type CloudTransport } from './cloud';

export type SharedBot = {
  id: string;
  projectId: string;
  workerId: string;
  workerName: string;
  audienceRevision: number;
  templateId: string;
  templateRevision: number;
  name: string;
  adapterId: string | null;
  model: string | null;
  createdBy: string;
  createdAt: string;
};

export type NewSharedBot = {
  workerId: string;
  templateId: string;
  templateRevision: number;
  name: string;
  requestId: string;
  confirmed: true;
};

export type SharedBotAccess = { ticket: string; expiresAt: string; botId: string };

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

function createBody({ workerId, templateId, templateRevision, name, requestId, confirmed }: NewSharedBot) {
  if (confirmed !== true) throw new Error('Review the template before creating a shared bot.');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(workerId)) throw new Error('Choose a project worker.');
  if (!Number.isSafeInteger(templateRevision) || templateRevision < 1) throw new Error('Invalid template revision.');
  if (/[/\\]/.test(name)) throw new Error('Use a display name for the shared bot.');
  return { workerId, templateId, templateRevision, name: name.trim(), requestId };
}

export function createCloudBotsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${key(projectId)}/shared-bots`;
  const access = (botId: string) => `${base}/${key(botId)}/access`;
  return {
    list: () => request<SharedBot[]>(base),
    create: (input: NewSharedBot) => request<SharedBot>(base, 'POST', createBody(input)),
    access: (botId: string) => request<SharedBotAccess>(access(botId), 'POST', {}),
    release: (botId: string, ticket: string) => request<null>(`${access(botId)}/release`, 'POST', { ticket }),
  };
}

export type CloudBotsApi = ReturnType<typeof createCloudBotsApi>;
