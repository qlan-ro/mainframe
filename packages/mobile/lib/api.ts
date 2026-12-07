import { getActiveToken, getActiveBaseUrl } from './auth';
import { daemonClient } from './daemon-client';
import type {
  Chat,
  Project,
  CustomCommand,
  Skill,
  AgentConfig,
  ProviderConfig,
  ToolResultImage,
} from '@qlan-ro/mainframe-types';
import type {
  AdapterInfo,
  ChatHistoryPayload,
  ChatSegment,
  ProviderCliStatus,
  ProviderQuota,
} from '@qlan-ro/mainframe-types';
import { isProviderQuota } from './quota-format';
import { isProviderCliStatus } from './cli-update-format';

async function headers(): Promise<Record<string, string>> {
  const token = await getActiveToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

async function baseUrl(): Promise<string> {
  const url = await getActiveBaseUrl();
  if (!url) throw new Error('No active server configured');
  return url;
}

function handleUnauthorized(path: string, hadBearer: boolean): void {
  if (!hadBearer) return;
  if (path.startsWith('/api/auth/')) return;
  daemonClient.markAuthRejected();
}

async function fetchJson<T>(path: string): Promise<T> {
  const h = await headers();
  const hadBearer = 'Authorization' in h;
  const res = await fetch(`${await baseUrl()}${path}`, { headers: h });
  if (res.status === 401) {
    handleUnauthorized(path, hadBearer);
    throw new Error(`HTTP 401`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return 'data' in body ? body.data : body;
}

async function postJson<T>(path: string, data?: unknown): Promise<T> {
  const h = await headers();
  const hadBearer = 'Authorization' in h;
  const res = await fetch(`${await baseUrl()}${path}`, {
    method: 'POST',
    headers: h,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (res.status === 401) {
    handleUnauthorized(path, hadBearer);
    throw new Error(`HTTP 401`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return 'data' in body ? body.data : body;
}

async function patchJson<T>(path: string, data?: unknown): Promise<T> {
  const h = await headers();
  const hadBearer = 'Authorization' in h;
  const res = await fetch(`${await baseUrl()}${path}`, {
    method: 'PATCH',
    headers: h,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (res.status === 401) {
    handleUnauthorized(path, hadBearer);
    throw new Error(`HTTP 401`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return 'data' in body ? body.data : body;
}

async function delJson<T>(path: string): Promise<T> {
  const h = await headers();
  const hadBearer = 'Authorization' in h;
  const res = await fetch(`${await baseUrl()}${path}`, {
    method: 'DELETE',
    headers: h,
  });
  if (res.status === 401) {
    handleUnauthorized(path, hadBearer);
    throw new Error(`HTTP 401`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return 'data' in body ? body.data : body;
}

/** A non-2xx reply, carrying the daemon's own `{ error }` message for callers that show it. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function requestJson<T>(method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown): Promise<T> {
  const h = await headers();
  const hadBearer = 'Authorization' in h;
  const res = await fetch(`${await baseUrl()}${path}`, {
    method,
    headers: h,
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (res.status === 401) {
    handleUnauthorized(path, hadBearer);
    throw new ApiRequestError(401, 'HTTP 401');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`;
    const code = typeof body?.code === 'string' ? body.code : undefined;
    throw new ApiRequestError(res.status, message, code);
  }
  return body && 'data' in body ? body.data : body;
}

export const getProjects = () => fetchJson<Project[]>('/api/projects');
/** `branch` is null when the project isn't a git repo. */
export const getProjectBranch = (projectId: string) =>
  fetchJson<{ branch: string | null }>(`/api/projects/${projectId}/git/branch`).then((r) => r.branch);
export const getChats = () => fetchJson<Chat[]>('/api/chats?includeTemporary=true');
export const getChatMessages = (chatId: string) =>
  fetchJson<ChatHistoryPayload>(`/api/chats/${chatId}/messages`).then((p) => p.messages);
export const getAdapters = () => fetchJson<AdapterInfo[]>('/api/adapters');
export const getProviderSettings = () => fetchJson<Record<string, ProviderConfig>>('/api/settings/providers');
export const discardChat = (chatId: string) => postJson(`/api/chats/${chatId}/discard`);
export const archiveChat = (chatId: string, deleteWorktree = true) =>
  postJson(`/api/chats/${chatId}/archive${deleteWorktree ? '' : '?deleteWorktree=false'}`);
export const renameChat = (chatId: string, title: string) => patchJson<Chat>(`/api/chats/${chatId}/title`, { title });
export const getAuthStatus = () => fetchJson<{ valid: boolean }>('/api/auth/status');
export const pairDevice = (deviceName: string) => postJson<{ pairingCode: string }>('/api/auth/pair', { deviceName });
export const confirmPairing = async (
  pairingCode: string,
  deviceName: string,
  clientDeviceId: string,
): Promise<{ token: string; deviceId: string }> => {
  const url = await baseUrl();
  const res = await fetch(`${url}/api/auth/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingCode, deviceName, clientDeviceId }),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body?.error ?? `HTTP ${res.status}`);
  }
  return body.data;
};
export const registerPushToken = (deviceId: string, pushToken: string) =>
  postJson('/api/auth/register-push', { deviceId, pushToken });
export const getLaunchStatus = (projectId: string) =>
  fetchJson<{ statuses: Record<string, string>; tunnelUrls: Record<string, string> }>(
    `/api/projects/${projectId}/launch/status`,
  );
export const startLaunch = (projectId: string, name: string) =>
  postJson(`/api/projects/${projectId}/launch/${name}/start`);
export const stopLaunch = (projectId: string, name: string) =>
  postJson(`/api/projects/${projectId}/launch/${name}/stop`);

export interface UploadedAttachment {
  id: string;
  name: string;
  mediaType: string;
  kind: 'image' | 'file';
  sizeBytes: number;
}

export async function uploadAttachments(
  chatId: string,
  attachments: { name: string; mediaType: string; data: string }[],
): Promise<UploadedAttachment[]> {
  const result = await postJson<{ attachments: UploadedAttachment[] }>(`/api/chats/${chatId}/attachments`, {
    attachments,
  });
  return result.attachments;
}

export const getCommands = () => fetchJson<CustomCommand[]>('/api/commands');

export const getSkills = (adapterId: string, projectPath: string) =>
  fetchJson<Skill[]>(
    `/api/adapters/${encodeURIComponent(adapterId)}/skills?projectPath=${encodeURIComponent(projectPath)}`,
  );

export const getAgents = (adapterId: string, projectPath: string) =>
  fetchJson<AgentConfig[]>(
    `/api/adapters/${encodeURIComponent(adapterId)}/agents?projectPath=${encodeURIComponent(projectPath)}`,
  );

export const createChat = (projectId: string, adapterId: string): Promise<Chat> =>
  postJson<Chat>('/api/chats', { projectId, adapterId });

export const interruptChat = (chatId: string): Promise<void> =>
  postJson(`/api/chats/${encodeURIComponent(chatId)}/interrupt`);

/**
 * `waitFor: 'transcript'` returns once history and pending permissions are restored while the daemon
 * keeps warming the CLI session; `initialWindow` also lets it answer from a validated persisted tail.
 * Omitted, the response is held for the full lifecycle restart. A daemon that predates the query ignores
 * it (and still holds the full restart), so callers opt in only for a daemon known to honor it.
 */
export interface ResumeChatOptions {
  waitFor: 'transcript';
  initialWindow?: boolean;
}

export const resumeChatRest = (chatId: string, options?: ResumeChatOptions): Promise<void> => {
  const query = options ? `?waitFor=${options.waitFor}${options.initialWindow ? '&initialWindow=true' : ''}` : '';
  return postJson(`/api/chats/${encodeURIComponent(chatId)}/resume${query}`);
};

export const editQueuedMessage = (chatId: string, messageId: string, content: string): Promise<void> =>
  requestJson('PATCH', `/api/chats/${encodeURIComponent(chatId)}/queue/${encodeURIComponent(messageId)}`, { content });

export const resumeQueuedMessages = (chatId: string): Promise<void> =>
  postJson<void>(`/api/chats/${encodeURIComponent(chatId)}/queue/resume`);

/**
 * Send now on a queue held by background work: sends the clicked row even though that work may still be running.
 * The daemon answers 409 when the row is no longer the head the hold is about.
 */
export const sendHeldQueueNow = (chatId: string, messageId: string): Promise<void> =>
  postJson<void>(`/api/chats/${encodeURIComponent(chatId)}/queue/send-now`, { messageId });

export const confirmQueuedMessage = (chatId: string, messageId: string): Promise<void> =>
  postJson<void>(`/api/chats/${encodeURIComponent(chatId)}/queue/${encodeURIComponent(messageId)}/confirm`);

export const getQueuedAttachment = (chatId: string, attachmentId: string) =>
  fetchJson<{ name: string; mediaType: string; data: string }>(
    `/api/chats/${encodeURIComponent(chatId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );

/**
 * Why the daemon could not take a queued message back. Only `sent` means it reached the agent; `unknown` means the
 * daemon cannot tell; `not_found` means no queued message has that id.
 */
export type QueueCancelReason = 'sent' | 'unknown' | 'not_found';

/** What became of a Remove: taken back, or why not. */
export type QueueCancelOutcome = 'cancelled' | QueueCancelReason;

/** A refusal without a reason (a daemon from before reasons existed) is `unknown`, never `sent`. */
export async function cancelQueuedMessage(chatId: string, messageId: string): Promise<QueueCancelOutcome> {
  const result = await delJson<{ cancelled: boolean; reason?: QueueCancelReason }>(
    `/api/chats/${encodeURIComponent(chatId)}/queue/${encodeURIComponent(messageId)}`,
  );
  if (result.cancelled) return 'cancelled';
  return result.reason ?? 'unknown';
}

/** Full (untruncated) output of a tool call whose result carries the `truncated` marker. */
export const getToolResultContent = (chatId: string, toolUseId: string): Promise<string> =>
  fetchJson<{ content: string }>(
    `/api/chats/${encodeURIComponent(chatId)}/tool-result/${encodeURIComponent(toolUseId)}`,
  ).then((r) => r.content);

/**
 * The only shape of tool-image reference the daemon issues. Anything else (an absolute URL, a
 * protocol-relative one, a path outside this route) is never requested: the bearer token goes to
 * the active daemon's own image route and nowhere else.
 */
const TOOL_IMAGE_REFERENCE = /^\/api\/chats\/[\w-]+\/tool-result\/[\w-]+\/images\/\d+\?v=[a-f0-9]{16}$/;

export const isToolImageReference = (uri: string): boolean => TOOL_IMAGE_REFERENCE.test(uri);

/** The original pixels behind a deferred tool-result image (`uri` is the daemon-relative reference). */
export async function getToolImage(uri: string): Promise<ToolResultImage> {
  if (!isToolImageReference(uri)) throw new Error('Invalid tool image reference');
  const image = await fetchJson<Partial<ToolResultImage> | null>(uri);
  if (
    typeof image?.data !== 'string' ||
    !image.data ||
    typeof image.mediaType !== 'string' ||
    !image.mediaType.startsWith('image/')
  ) {
    throw new Error('Tool image not available');
  }
  return { mediaType: image.mediaType, data: image.data };
}

export const searchFiles = (projectId: string, query: string, limit = 20) =>
  fetchJson<{ name: string; path: string; type: string }[]>(
    `/api/projects/${projectId}/search/files?q=${encodeURIComponent(query)}&limit=${limit}`,
  );

/** Cancels a delegated task the chat's agent started. 404 when the task is unknown or already gone. */
export const cancelDelegatedTask = (chatId: string, taskId: string): Promise<void> =>
  postJson<void>(`/api/chats/${encodeURIComponent(chatId)}/delegated-tasks/${encodeURIComponent(taskId)}/cancel`);

/** Drops a message the daemon holds for a busy chat. 404 once it has been delivered. */
export const cancelAgentOutboxEntry = (chatId: string, entryId: string): Promise<void> =>
  delJson<void>(`/api/chats/${encodeURIComponent(chatId)}/agent-outbox/${encodeURIComponent(entryId)}`);

/** Per-chat transcript lookup behind the `@` picker's chat results (daemon route added after v2.5). */
export type TranscriptResolution =
  | { chatId: string; state: 'resolved'; path: string }
  | { chatId: string; state: 'unavailable'; reason: string }
  | { chatId: string; state: 'unknown' };

export const resolveSessionTranscripts = (chatIds: string[]): Promise<TranscriptResolution[]> =>
  postJson<{ resolutions: TranscriptResolution[] }>('/api/session-transcripts/resolve', { chatIds }).then(
    (r) => r.resolutions,
  );

export const addMention = (chatId: string, kind: 'file' | 'agent', name: string, path?: string) =>
  postJson(`/api/chats/${chatId}/mentions`, { kind, name, path });

export async function getLaunchConfigs(
  projectId: string,
): Promise<{ name: string; command: string; preview: boolean }[]> {
  const data = await fetchJson<{ name: string; runtimeExecutable: string; runtimeArgs: string[]; preview?: boolean }[]>(
    `/api/projects/${projectId}/launch/configs`,
  );
  return (data ?? []).map((c) => ({
    name: c.name,
    command: `${c.runtimeExecutable} ${c.runtimeArgs.join(' ')}`,
    preview: c.preview === true,
  }));
}

/** Provider segments of a chat; a daemon without provider switching answers 404. */
export const getChatSegments = (chatId: string) =>
  requestJson<ChatSegment[]>('GET', `/api/chats/${encodeURIComponent(chatId)}/segments`);

/** Continue a chat on another provider; the daemon refuses (409/422) with a readable message. */
export const switchChatProvider = (chatId: string, body: { adapterId: string; model?: string }) =>
  requestJson<Chat>('POST', `/api/chats/${encodeURIComponent(chatId)}/switch-provider`, body);

/** Fork a chat; `fromMessageId` cuts the fork immediately before that sent user message. */
export const forkChat = (chatId: string, body?: { fromMessageId: string }) =>
  requestJson<Chat>('POST', `/api/chats/${encodeURIComponent(chatId)}/fork`, body ?? {});

/** Plan quota for a provider; `null` when the daemon has no observation yet (an empty envelope). */
export const getProviderQuota = (providerId: string): Promise<ProviderQuota | null> =>
  fetchJson<unknown>(`/api/providers/${encodeURIComponent(providerId)}/quota`).then((q) =>
    isProviderQuota(q) ? q : null,
  );

/** Forces a fresh pull; `null` when the provider still has nothing to report. */
export const refreshProviderQuota = (providerId: string): Promise<ProviderQuota | null> =>
  postJson<unknown>(`/api/providers/${encodeURIComponent(providerId)}/quota/refresh`).then((q) =>
    isProviderQuota(q) ? q : null,
  );

/** Only the providers the daemon knows how to update. Throws on daemons without the route. */
export const getProviderCliStatuses = (): Promise<ProviderCliStatus[]> =>
  fetchJson<unknown>('/api/providers/cli-status').then((list) =>
    Array.isArray(list) ? list.filter(isProviderCliStatus) : [],
  );

export const checkProviderCli = (providerId: string): Promise<ProviderCliStatus> =>
  postJson<ProviderCliStatus>(`/api/providers/${encodeURIComponent(providerId)}/cli/check`);

export const updateProviderCli = (providerId: string): Promise<ProviderCliStatus> =>
  postJson<ProviderCliStatus>(`/api/providers/${encodeURIComponent(providerId)}/cli/update`);
