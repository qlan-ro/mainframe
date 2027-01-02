/**
 * Requests to one of this person's workers without switching to it, through
 * the pairing it already has. Nothing here pairs, signs in or falls back.
 */
import { recordBot } from '@/features/sessions/runtime/worker-sessions';
import { workerInSentence } from '@/lib/daemon/local-target';
import { createRelayDevice, type TrustedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createAdaptersApi } from '@qlan-ro/mainframe-client-core/api/adapters';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import type { WorktreeCheck } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { createProjectsApi, type ProjectPlace } from '@qlan-ro/mainframe-client-core/api/projects';
import { createProjectBotsApi } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { createArtifactsApi } from '@qlan-ro/mainframe-client-core/api/artifacts';
import { createArtifactPreviewsApi } from '@qlan-ro/mainframe-client-core/api/artifact-previews';
import { createPrivateForkApi } from '@qlan-ro/mainframe-client-core/api/private-fork';
import { createFilesApi } from '@qlan-ro/mainframe-client-core/api/files';
import { createGitApi } from '@qlan-ro/mainframe-client-core/api/git';
import { createTodosApi } from '@qlan-ro/mainframe-client-core/api/todos';
import { createSessionMovesApi, type MoveRemote } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import type {
  AdapterInfo,
  ArtifactDraft,
  ArtifactDraftPrevious,
  ArtifactDraftSummary,
  DecideArtifactDraftInput,
  EditArtifactDraftInput,
  MarkArtifactPublishedInput,
  BotDirectory,
  BotEditUpdate,
  BotFace,
  BotSkill,
  Chat,
  ChatHistoryPayload,
  ConsultRequest,
  CoordinatorReplacement,
  DelegationUpdate,
  GitCheckoutStatus,
  HandoffDecision,
  HandoffProposal,
  HomeConsult,
  NewProjectBot,
  Project,
  ProjectBot,
  RecentFoldersResponse,
  ReleasedForks,
} from '@qlan-ro/mainframe-types';
import { useSyncExternalStore } from 'react';
import { browserQuery } from '@/lib/api/browser-query';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { daemonTarget, peekRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { knownWorkspace } from '@/features/project-workers/known-workspaces';
import { dropTicket, workspaceTarget } from '@/features/project-workers/workspace-target';
import { LOCAL_WORKER, noteRemoteBots } from './placement-store';
import { workerSessionsApi, type WorkerSessionsApi } from './worker-sessions-api';

const TIMEOUT_MS = 8000;
/** It compares branches, copies files and deletes a folder of any size. */
const ARCHIVE_TIMEOUT_MS = 120_000;

export class WorkerUnavailable extends Error {
  override name = 'WorkerUnavailable';
}

/** It may answer again later, unlike a worker that is unpaired or refuses access. */
export class WorkerOffline extends WorkerUnavailable {
  constructor(label: string) {
    super(`${label} is offline or unreachable.`);
  }
}

interface Target {
  baseUrl: string;
  token: string | null;
  label: string;
}

export function workerLabel(workerId: string): string {
  if (workerId === LOCAL_WORKER) return 'This Mac';
  const active = getActiveDaemon();
  if (active.id === workerId) return active.label;
  if (isWorkspace(workerId)) return knownWorkspace(workerId)?.name ?? 'Project worker';
  return peekRemoteDaemons().find((m) => m.id === workerId)?.label ?? 'Unpaired worker';
}

async function projectWorker(workerId: string, label: string) {
  const target = await workspaceTarget(workerId).catch(() => {
    throw new WorkerOffline(label);
  });
  if (!target) throw new WorkerUnavailable(`You no longer have access to ${workerInSentence(label)}.`);
  return target;
}

async function targetOf(workerId: string): Promise<Target> {
  const active = getActiveDaemon();
  const label = workerLabel(workerId);
  const elsewhere = () => (isWorkspace(workerId) ? projectWorker(workerId, label) : daemonTarget(workerId));
  const target = active.id === workerId ? active : await elsewhere();
  if (target == null) {
    if (workerId === LOCAL_WORKER) throw new WorkerUnavailable('This Mac isn’t reachable from here.');
    throw new WorkerUnavailable('That worker is no longer paired with this Mac.');
  }
  if (target.kind === 'remote' && !target.token) throw new WorkerUnavailable(`Pair ${label} again to use it.`);
  return { baseUrl: target.baseUrl, token: target.token, label };
}

function timedFetch(label: string, timeoutMs = TIMEOUT_MS): ClientFetch {
  return async (url, init) => {
    const controller = new AbortController();
    const signal = init.signal as AbortSignal | undefined;
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    try {
      // `keepalive` lets a deletion get through while the window closes.
      const keepalive = init.method !== 'GET' && !init.body;
      return await fetch(url, { ...(init as RequestInit), signal: controller.signal, keepalive });
    } catch {
      throw new WorkerOffline(label);
    } finally {
      signal?.removeEventListener('abort', abort);
      clearTimeout(timer);
    }
  };
}

function explain(workerId: string, label: string, error: unknown): never {
  if (!(error instanceof ApiRequestError) || error.status !== 401) throw error;
  if (!isWorkspace(workerId)) throw new WorkerUnavailable(`Pair ${label} again to use it.`);
  dropTicket(workerId);
  throw new WorkerUnavailable(`${label} refused access. Try again.`);
}

/** A worker without the route answers 404 or 405 with no sentence of its own. */
export function explainMissing(label: string, error: unknown): never {
  const missing = error instanceof ApiRequestError && (error.status === 404 || error.status === 405);
  if (missing && error.message.includes(`(HTTP ${error.status})`))
    throw new Error(`Update Mainframe on ${workerInSentence(label)} to make this change.`);
  throw error;
}

export interface WorkerApi {
  workerId: string;
  label: string;
  /** Identifies the pairing used; kept in memory only. */
  pairing: string;
  /** Where its event stream listens. Kept in memory only, like `pairing`. */
  endpoint: { baseUrl: string; token: string | null };
  /** The AI providers it knows, installed or not. */
  adapters(): Promise<AdapterInfo[]>;
  projects(): Promise<Project[]>;
  setProjectPlace(projectId: string, place: ProjectPlace): Promise<void>;
  projectFolders(projectId: string): Promise<string[]>;
  recentFolders(): Promise<RecentFoldersResponse>;
  folders: Pick<ReturnType<typeof createFilesApi>, 'openFolder'>;
  clones: Pick<ReturnType<typeof createSessionMovesApi>, 'startClone' | 'cloneStatus' | 'cancelClone'>;
  createProject(name: string, folders?: string[], requestId?: string): Promise<Project>;
  directory(projectId: string): Promise<BotDirectory>;
  create(projectId: string, input: NewProjectBot): Promise<ProjectBot>;
  skills(projectId: string, adapterId: string): Promise<BotSkill[]>;
  /** Changes to the bots a project has. A worker too old for them asks for an update. */
  changes: {
    edit(projectId: string, botId: string, input: BotEditUpdate): Promise<ProjectBot>;
    remove(projectId: string, botId: string): Promise<ProjectBot>;
    setFace(projectId: string, botId: string, face: BotFace): Promise<ProjectBot>;
    setDelegation(projectId: string, input: DelegationUpdate): Promise<ProjectBot>;
    replaceCoordinator(projectId: string, input: CoordinatorReplacement): Promise<ProjectBot>;
  };
  open(projectId: string, botId: string, adapterId?: string): Promise<Chat>;
  archiveCheck(chatId: string): Promise<WorktreeCheck>;
  chat(chatId: string): Promise<Chat>;
  messages(chatId: string): Promise<ChatHistoryPayload>;
  sessions: WorkerSessionsApi;
  consult(projectId: string, botId: string, input: ConsultRequest): Promise<{ chatId: string }>;
  consults(projectId: string, homeChatId: string): Promise<HomeConsult[]>;
  /** What the coordinator in that conversation proposed. */
  handoffs(projectId: string, homeChatId: string): Promise<HandoffProposal[]>;
  decideHandoff(
    projectId: string,
    id: string,
    decision: 'approve' | 'decline',
    input: HandoffDecision,
  ): Promise<HandoffProposal>;
  handoffStarted(
    projectId: string,
    id: string,
    input: { homeChatId: string; chatId: string },
  ): Promise<HandoffProposal>;
  drafts: {
    list(projectId: string): Promise<ArtifactDraftSummary[]>;
    get(projectId: string, draftId: string): Promise<ArtifactDraft>;
    edit(projectId: string, draftId: string, input: EditArtifactDraftInput): Promise<ArtifactDraft>;
    markPublished(projectId: string, draftId: string, input: MarkArtifactPublishedInput): Promise<ArtifactDraft>;
    remove(projectId: string, draftId: string): Promise<void>;
    previous(projectId: string, draftId: string): Promise<ArtifactDraftPrevious>;
    undo(projectId: string, draftId: string, input: DecideArtifactDraftInput): Promise<ArtifactDraft>;
    keep(projectId: string, draftId: string, input: DecideArtifactDraftInput): Promise<ArtifactDraft>;
    previews(projectId: string): ReturnType<typeof createArtifactPreviewsApi>;
  };
  removeTask(id: string): Promise<void>;
  /** Other people's devices that can open what that worker shares. */
  trustedDevices(): Promise<TrustedPeer[]>;
  /** Moves this person's private forks out of a project they lost. Safe to repeat. */
  releaseForks(projectId: string): Promise<ReleasedForks>;
  /** The project's checkout on that worker: exact revision and dirty-file count. */
  checkout(projectId: string): Promise<GitCheckoutStatus>;
  /** Where another worker could clone the project from. */
  cloneSource(projectId: string): Promise<MoveRemote>;
}

export async function workerApi(workerId: string): Promise<WorkerApi> {
  const target = await targetOf(workerId);
  const request = timedFetch(target.label);
  const config = { getBaseUrl: () => target.baseUrl, getToken: () => target.token };
  const http = createHttpClient(config, request);
  const archiving = createHttpClient(config, timedFetch(target.label, ARCHIVE_TIMEOUT_MS));
  const projects = createProjectsApi(http, request);
  const bots = createProjectBotsApi(http);
  const artifacts = createArtifactsApi(http);
  const git = createGitApi(http, browserQuery);
  const call = <T>(request: Promise<T>) => request.catch((e: unknown) => explain(workerId, target.label, e));
  const change = <T>(request: Promise<T>) => call(request.catch((e: unknown) => explainMissing(target.label, e)));
  const took = (projectId: string) => (bot: ProjectBot) => {
    recordBot(workerId, projectId, bot);
    return bot;
  };
  const chatUrl = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}`;
  return {
    workerId,
    label: target.label,
    pairing: `${target.baseUrl}\n${target.token ?? ''}`,
    endpoint: { baseUrl: target.baseUrl, token: target.token },
    adapters: () => call(createAdaptersApi(http, browserQuery).getAdapters(0)),
    recentFolders: () =>
      call(http.request<RecentFoldersResponse>('GET', `${http.apiBase()}/api/filesystem/recent-folders`)),
    folders: createFilesApi(http, browserQuery),
    projects: () => call(projects.getProjects(0)),
    setProjectPlace: (projectId, place) => call(projects.setProjectPlace(0, projectId, place)),
    projectFolders: (projectId) => call(projects.getProjectFolders(0, projectId)),
    clones: createSessionMovesApi(http, 0),
    createProject: (name, folders = [], requestId) => change(projects.createNamedProject(0, name, folders, requestId)),
    directory: async (projectId) => {
      const note = noteRemoteBots({ workerId, projectId });
      const directory = await call(bots.list(0, projectId));
      note(directory.bots);
      return directory;
    },
    create: (projectId, input) => call(bots.create(0, projectId, input)).then(took(projectId)),
    skills: (projectId, adapterId) => call(bots.skills(0, projectId, adapterId)),
    changes: {
      edit: (projectId, botId, input) => change(bots.edit(0, projectId, botId, input)).then(took(projectId)),
      remove: (projectId, botId) => change(bots.remove(0, projectId, botId)).then(took(projectId)),
      setFace: (projectId, botId, face) => change(bots.setFace(0, projectId, botId, face)).then(took(projectId)),
      setDelegation: (projectId, input) => change(bots.setDelegation(0, projectId, input)),
      replaceCoordinator: (projectId, input) => change(bots.replaceCoordinator(0, projectId, input)),
    },
    open: (projectId, botId, adapterId) => call(bots.open(0, projectId, botId, { adapterId })),
    archiveCheck: (id) => call(createChatsApi(archiving, browserQuery, (url) => url).checkArchive(0, id)),
    chat: (chatId) => call(http.request<Chat>('GET', chatUrl(chatId))),
    messages: (chatId) => call(http.request<ChatHistoryPayload>('GET', `${chatUrl(chatId)}/messages`)),
    sessions: workerSessionsApi(http, archiving, target, call),
    consult: (projectId, botId, input) => call(bots.consult(0, projectId, botId, input)),
    consults: (projectId, homeChatId) => call(bots.consults(0, projectId, homeChatId)),
    handoffs: (projectId, homeChatId) => call(bots.handoffs(0, projectId, homeChatId)),
    decideHandoff: (projectId, id, decision, input) => call(bots.decideHandoff(0, projectId, id, decision, input)),
    handoffStarted: (projectId, id, input) => call(bots.handoffStarted(0, projectId, id, input)),
    drafts: {
      list: (projectId) => call(artifacts.listArtifactDrafts(projectId)),
      get: (projectId, draftId) => call(artifacts.getArtifactDraft(projectId, draftId)),
      edit: (projectId, draftId, input) => call(artifacts.editArtifactDraft(projectId, draftId, input)),
      markPublished: (projectId, draftId, input) => call(artifacts.markArtifactPublished(projectId, draftId, input)),
      remove: (projectId, draftId) => call(artifacts.deleteArtifactDraft(projectId, draftId)),
      previous: (projectId, draftId) => call(artifacts.getPreviousArtifactDraft(projectId, draftId)),
      undo: (projectId, draftId, input) => call(artifacts.undoAgentChange(projectId, draftId, input)),
      keep: (projectId, draftId, input) => call(artifacts.keepAgentChange(projectId, draftId, input)),
      previews: (projectId) => createArtifactPreviewsApi(http, projectId),
    },
    removeTask: (id) => call(createTodosApi(http).deleteTodo(0, id)),
    trustedDevices: () =>
      call(createRelayDevice((path) => http.request('GET', `${http.apiBase()}/api/relay/${path}`)).trusted()),
    releaseForks: (projectId) => call(createPrivateForkApi(http).release(0, projectId)),
    checkout: (projectId) => call(git.getGitCheckoutStatus(0, projectId)),
    cloneSource: (projectId) => call(createSessionMovesApi(http, 0).projectRemote(projectId)),
  };
}

/** A first user message started the provider turn; opening a conversation starts none. */
export function conversationStarted(chat: Chat): boolean {
  return !!chat.claudeSessionId || chat.totalTokensInput > 0 || !!chat.isRunning || chat.displayStatus === 'working';
}

/** The active worker's id, without needing the active-daemon provider. */
export function useActiveWorkerId(): string {
  return useSyncExternalStore(subscribeActiveDaemon, () => getActiveDaemon().id);
}
