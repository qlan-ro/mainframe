import type {
  Chat,
  DetectedPr,
  EffortLevel,
  ExecutionMode,
  MoveFetch,
  MoveLeaveOut,
  MoveRequest,
  NextStepOutcome,
  PrivateForkRow,
  ProjectClone,
  TagColor,
  TaskKey,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

type Listing<T> = { total: number; items: T[] };
type Change = { kind: 'added' | 'modified' | 'deleted' | 'typeChanged'; path: string };
export type DestinationAdvert = { objectFormat: string; tips: string[] };
/** Sent back whole in a review or a check; the source ignores `fetch`. */
export type FetchedAdvert = DestinationAdvert & { fetch?: MoveFetch };
export type MoveLink = { moveId: string; workerId: string; projectId: string; fingerprint: string };
/** The link as the source kept it. `leftOut`: new files that stayed in the chat's folder there. */
export type SourceLink = MoveLink & { leftOut?: string[] };
type Manifest = {
  version: number;
  objectFormat: string;
  base: string;
  head: string;
  indexTree: string;
  worktreeTree: string;
  indexCommit: string;
  worktreeCommit: string;
  fingerprint: string;
};
/** Something the chat shows that cannot move. The moved conversation says so at its place. */
export type MoveLoss =
  | { kind: 'attachment'; name: string }
  | {
      kind: 'botAnswer';
      bot: string;
      question: string;
      /** The bot was still answering or stopped early, or its own chat can't be read any more. */
      reason: 'unfinished' | 'unavailable';
    };
export interface MoveReview {
  updatedAt: string;
  /** The session is shared now. Committing the move ends that share. */
  shared: boolean;
  losses: MoveLoss[];
  /** Titles of the timers the chat's agent set. They end with the move. */
  scheduled: string[];
  git: {
    manifest: Manifest;
    branch: string | null;
    commits: Listing<{ sha: string; subject: string }>;
    staged: Listing<Change>;
    unstaged: Listing<Change>;
    ignored: Listing<string>;
    /** Files that would travel and look like secrets: uncommitted, staged or in an unpushed commit. */
    secrets: Listing<string>;
    payloadBytes: number;
    /** New files kept out that exist now. Missing from a worker too old to leave any out. */
    leftOut?: Listing<string>;
  };
}
export type MoveCheck = MoveLeaveOut & { advert: DestinationAdvert; fingerprint: string; updatedAt: string };
/** How the chat runs. The model and the tuning belong to `adapterId`; another provider takes its own defaults. */
export type MovedSettings = {
  adapterId: string;
  permissionMode: ExecutionMode;
  planMode: boolean;
  model?: string;
  effort?: EffortLevel;
  fast?: boolean;
  ultracode?: boolean;
  adaptiveThinking?: boolean;
};
/** What the chat keeps on another of the owner's own workers. The source writes it and the destination checks it. */
export type MovedState = {
  settings: MovedSettings;
  pinned: boolean;
  tags: { name: string; color: TagColor }[];
  pullRequests: DetectedPr[];
  /** `row` counts the conversation's rows from 0. */
  bookmarks: { row: number; excerpt: string; turnTime: number }[];
  /** The task the chat was started for. */
  taskKey?: TaskKey;
};
type Stage = {
  manifest: Manifest;
  /** Leave out after `uploadBundle`. Inline base64 is limited to 16 MB. */
  moveId: string;
  adapterId: string;
  title: string;
  rows: PrivateForkRow[];
  /** The branch the source had checked out. `activate` returns the name it got as `branchName`. */
  branch?: string;
  /** What the agent does first on the destination. Only for the owner's own workers. */
  nextStep?: string;
  /** The link of the worker the chat leaves, for the note that opens it. Only for the owner's own workers. */
  source?: string;
  /** New files that stayed on the source, for the same note. */
  leftOut?: string[];
  /** Without it the chat asks before every action, whatever the destination's defaults are. */
  state?: MovedState;
};
/** `leftOut`: new files the owner kept back. */
export type CheckoutReview = { git: MoveReview['git']; path: string; leftOut?: string[] };
/** The whole conversation, read on the source. `updatedAt` must match the review's. */
export type MoveConversation = {
  title: string;
  adapterId: string;
  updatedAt: string;
  rows: PrivateForkRow[];
  /** Missing from an older worker. Never sent to another person. */
  state?: MovedState;
};
/** `remote.url` has no credentials. `reason` says why there is nothing to clone from. */
export type MoveRemote = { remote: { name: string; url: string } | null; reason: string | null };
export type UploadedBundle = { moveId: string; fingerprint: string; bytes: number };
/**
 * `cloneId` is 21 to 64 letters, digits, `-` or `_`. Reuse it to retry a lost reply. With `projectId` the clone
 * becomes that named project's working folder; without it, a project of its own called `name`.
 */
export type CloneStart = { cloneId: string; url: string; folder: string; name?: string; projectId?: string };
export type ActivatedChat = Chat & { nextStep?: NextStepOutcome };
type Receipt = Pick<MoveLink, 'moveId' | 'fingerprint'>;

function moveUrls(base: string) {
  const root = base + '/api';
  return {
    root,
    origin: (chatId: string) => `${root}/chats/${encodeURIComponent(chatId)}/move`,
    target: (projectId: string) => `${root}/projects/${encodeURIComponent(projectId)}/continuations`,
  };
}

/** Carries a move's files between the workers, up to `MAX_MOVE_BYTES`. */
export function createMoveTransferApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'requestBytes' | 'sendBytes'>,
  port: number,
) {
  const { origin, target } = moveUrls(http.apiBase(port));
  return {
    /** The bundle and its manifest as one opaque stream for `uploadBundle`. */
    exportBundle: (chatId: string, check: MoveCheck) => http.requestBytes(origin(chatId) + '/export-stream', check),
    /** Stores the files `stage` uses. Sending them again replaces them. */
    uploadBundle: (projectId: string, moveId: string, bundle: ArrayBuffer) =>
      http.sendBytes<UploadedBundle>(
        'PUT',
        `${target(projectId)}/${encodeURIComponent(moveId)}/bundle`,
        'application/x-mainframe-move',
        bundle,
      ),
  };
}
export type MoveTransferApi = ReturnType<typeof createMoveTransferApi>;

export function createSessionMovesApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  port: number,
) {
  const { root, origin, target } = moveUrls(http.apiBase(port));
  const clones = `${root}/projects/clones`;
  const request = (chatId: string, id: string) => `${origin(chatId)}/requests/${encodeURIComponent(id)}`;
  return {
    /** This worker's stable, nonsecret id; a personal move link stores it as `worker:<id>`. */
    identity: () => http.request<{ id: string }>('GET', `${root}/projects/continuation-worker-id`),
    status: (chatId: string) => http.request<SourceLink | null>('GET', origin(chatId)),
    resolve: (chatId: string, receipt: Receipt) =>
      http.request<MoveLink | null>('POST', origin(chatId) + '/resolve', receipt),
    /** `chatId`: what the chat became on the owner's other worker. The original leaves every list from then on. */
    arrived: (original: string, receipt: Receipt & { chatId: string }) =>
      http.request<{ ok: true }>('POST', origin(original) + '/arrived', receipt),
    /** The moves the chat's agent suggested, oldest first. At most one is pending. */
    requests: (chatId: string) => http.request<MoveRequest[]>('GET', origin(chatId) + '/requests'),
    declineRequest: (chatId: string, id: string) => http.request<MoveRequest>('POST', request(chatId, id) + '/decline'),
    /** Records the move that carries the suggestion out. It moves nothing, and repeats safely for the same `moveId`. */
    acceptRequest: (chatId: string, id: string, moveId: string) =>
      http.request<MoveRequest>('POST', request(chatId, id) + '/accept', { moveId }),
    advertise: (projectId: string) => http.request<FetchedAdvert>('GET', target(projectId)),
    review: (chatId: string, advert: DestinationAdvert & MoveLeaveOut) =>
      http.request<MoveReview>('POST', origin(chatId) + '/review', advert),
    conversation: (chatId: string) => http.request<MoveConversation>('GET', origin(chatId) + '/conversation'),
    remote: (chatId: string) => http.request<MoveRemote>('GET', origin(chatId) + '/remote'),
    /** `remote` for a project, when no session of it is chosen yet. */
    projectRemote: (projectId: string) =>
      http.request<MoveRemote>('GET', `${root}/projects/${encodeURIComponent(projectId)}/clone-source`),
    startClone: (body: CloneStart) => http.request<ProjectClone>('POST', clones, body),
    cloneStatus: (cloneId: string) => http.request<ProjectClone>('GET', `${clones}/${encodeURIComponent(cloneId)}`),
    /** Asks it to stop. It reads `cancelled` once its files are gone. */
    cancelClone: (cloneId: string) =>
      http.request<ProjectClone>('POST', `${clones}/${encodeURIComponent(cloneId)}/cancel`),
    stage: (projectId: string, body: Stage) => http.request<Receipt>('POST', target(projectId) + '/stage', body),
    /** `settings`: the ones staged on the destination. The source refuses once the chat has others. */
    commit: (chatId: string, link: MoveLink, check: MoveCheck, settings?: MovedSettings) =>
      http.request<MoveLink>('POST', origin(chatId) + '/commit', { link, check, settings }),
    reviewCheckout: (projectId: string, receipt: Receipt) =>
      http.request<CheckoutReview>('POST', target(projectId) + '/review', receipt),
    /** `person`: who handed the chat over. */
    activate: (projectId: string, receipt: Receipt & { reviewedFingerprint?: string; person?: string }) =>
      http.request<ActivatedChat>('POST', target(projectId) + '/activate', receipt),
    discard: (projectId: string, receipt: Receipt) =>
      http.request<boolean>('POST', target(projectId) + '/discard', receipt),
  };
}
export type SessionMovesApi = ReturnType<typeof createSessionMovesApi>;
