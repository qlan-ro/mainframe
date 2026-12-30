import { cloudRequester, type CloudTransport } from './cloud';
import { cloudId } from './cloud-path';

/** Who can use a shared bot and read all its conversations. The project owner always belongs too. */
export type BotReaders =
  /** Everyone with access to its worker. */
  | { audience: 'project' }
  /** The selected teammates who can use its worker now. */
  | { audience: 'selected'; membershipIds: string[] };

export type SharedBot = {
  id: string;
  projectId: string;
  workerId: string;
  workerName: string;
  audienceRevision: number;
  name: string;
  purpose?: string;
  adapterId: string | null;
  model: string | null;
  createdBy: string;
  createdAt: string;
  /** Send it back with an edit or a removal. */
  revision: number;
  /** Set once the owner removed the bot. Its conversations can still be read. */
  removedAt: string | null;
} & BotReaders;

/** What the project owner edits. */
export type SharedBotSettings = SharedBot & { instructions: string };

/** Replaces every field, so start from the settings that were read. */
export type SharedBotEdit = {
  revision: number;
  name: string;
  purpose?: string;
  instructions: string;
  model: string | null;
} & ({ audience: 'project' } | { audience: 'selected'; membershipIds: string[] });

/** Sending the same `requestId` again returns the bot it created. */
export type NewSharedBot = {
  workerId: string;
  name: string;
  purpose?: string;
  /** Read by the bot and the project owner only. */
  instructions: string;
  skills: string[];
  adapterId: string | null;
  model: string | null;
  requestId: string;
};

export type SharedBotAccess = { ticket: string; expiresAt: string; botId: string };

function createBody({ workerId, name, purpose, instructions, skills, adapterId, model, requestId }: NewSharedBot) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(workerId)) throw new Error('Choose a project worker.');
  if (/[/\\]/.test(name)) throw new Error('Use a display name for the shared bot.');
  return { workerId, purpose, name: name.trim(), instructions, skills, adapterId, model, requestId };
}

function editBody(input: SharedBotEdit) {
  const { revision, name, instructions, model, audience } = input;
  if (/[/\\]/.test(name)) throw new Error('Use a display name for the shared bot.');
  const membershipIds = input.audience === 'selected' ? input.membershipIds : [];
  return { revision, purpose: input.purpose, name: name.trim(), instructions, model, audience, membershipIds };
}

export function createCloudBotsApi(transport: CloudTransport, projectId: string) {
  const request = cloudRequester(transport);
  const base = `/v1/projects/${cloudId(projectId)}/shared-bots`;
  const access = (botId: string) => `${base}/${cloudId(botId)}/access`;
  return {
    list: () => request<SharedBot[]>(base),
    /** Removed bots whose conversations this member can still read. */
    removed: () => request<SharedBot[]>(`${base}?removed=true`),
    /** Owner only, like `edit` and `remove`. */
    settings: (botId: string) => request<SharedBotSettings>(`${base}/${cloudId(botId)}`),
    /** 409 `stale_revision` when someone else changed the bot first. */
    edit: (botId: string, input: SharedBotEdit) =>
      request<SharedBotSettings>(`${base}/${cloudId(botId)}`, 'PUT', editBody(input)),
    remove: (botId: string, revision: number) =>
      request<SharedBot>(`${base}/${cloudId(botId)}?revision=${revision}`, 'DELETE'),
    create: (input: NewSharedBot) => request<SharedBot>(base, 'POST', createBody(input)),
    access: (botId: string) => request<SharedBotAccess>(access(botId), 'POST', {}),
    release: (botId: string, ticket: string) => request<null>(`${access(botId)}/release`, 'POST', { ticket }),
  };
}

export type CloudBotsApi = ReturnType<typeof createCloudBotsApi>;
