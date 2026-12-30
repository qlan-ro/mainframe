import type { FileReference, TurnContext } from './acp/extensions-prompt.js';

/**
 * What a question that starts a chat of its own takes along from the project, never a memory.
 * In a shared project `projectInstructions` is always set, empty when the team has none.
 */
export type ProjectContext = Pick<TurnContext, 'projectInstructions' | 'projectKnowledge'>;

export interface ProjectBot {
  id: string;
  name: string;
  coordinator: boolean;
  instructions: string;
  skills: string[];
  /** The coordinator's value is the project's one delegation setting. */
  delegation: 'ask' | 'manual';
  adapterId: string | null;
  model: string | null;
  chatId: string | null;
  shared: boolean;
  /** A personal specialist, listed in every regular project on this personal worker. Its id and chats are this project's own. */
  personal: boolean;
  /** What the bot remembers. Only its own turns may read it. */
  memory: string;
  /** Set once the bot is removed. Its conversations stay readable. */
  removedAt: string | null;
}

/** What a member edits on one bot in one save, checked against the last read values. */
export interface BotEdit {
  name: string;
  instructions: string;
  skills: string[];
  memory: string;
}

export interface BotEditUpdate {
  previous: BotEdit;
  next: BotEdit;
}

/** A change to the coordinator's delegation, which covers every bot in the project. */
export interface DelegationUpdate {
  previous: ProjectBot['delegation'];
  next: ProjectBot['delegation'];
}

/** Replaces the coordinator `previousId`, so a repeated request replaces it once. */
export interface CoordinatorReplacement {
  previousId: string;
  name: string;
  adapterId?: string;
  model?: string;
  /** In a shared project, the Cloud `coordinatorRevision` this replacement applies. Each one is applied once. */
  cloudRevision?: number;
}

export interface ProjectInstructions {
  revision: number;
  projectInstructions: string;
  myInstructions: string;
}

export interface BotDirectory extends ProjectInstructions {
  bots: ProjectBot[];
  /** Bots that were removed. Their conversations stay readable and take no messages. */
  removed: ProjectBot[];
  /** The Cloud `coordinatorRevision` this worker last applied, 0 before any. When Cloud's differs, replace the coordinator. */
  coordinatorRevision: number;
}

/** A skill a specialist can name, as its provider lists it for the project. */
export interface BotSkill {
  name: string;
  description: string;
}

export interface NewProjectBot {
  name: string;
  instructions: string;
  adapterId: string;
  model?: string;
  skills?: string[];
  delegation?: ProjectBot['delegation'];
  /** List it in every regular project on this personal worker. Project workers refuse it. */
  personal?: boolean;
}

export interface ConsultDraft {
  projectId: string;
  origin: string;
  id: string;
  revision: number;
}

export interface ConsultDraftChoice extends ConsultDraft {
  title: string;
  cloud: boolean;
}

export interface ConsultRequest extends ProjectContext {
  requestId: string;
  /** The chat that asks: any of the member's open, saved chats in the project. */
  homeChatId: string;
  /** The message in that chat the answer belongs under. */
  messageId?: string;
  question: string;
  draft?: ConsultDraft;
  /** One file the member chose for this consult; it reaches that turn only. */
  fileReference?: FileReference;
  /** Files and pictures the question brings along, under the limits of an upload. */
  attachments?: { name: string; mediaType: string; data: string }[];
}

/** The member's answer to a proposal, from the Home it was made in. An approval starts a consult. */
export interface HandoffDecision extends ProjectContext {
  homeChatId: string;
  /** The message the approved consult's answer belongs under. */
  messageId?: string;
  /** For a bot on another worker: the Home there its question is asked from. An approval needs it. */
  remoteHomeChatId?: string;
  /** For a bot on another worker: an approved question was looked for there and never arrived. */
  neverStarted?: boolean;
}

export interface HomeConsult {
  botId: string;
  name: string;
  chatId: string;
  question: string;
  /** The message the question was asked from, when the chat named one. */
  messageId?: string;
  /** The ID it was asked under. An older worker sends none. */
  requestId?: string;
}

/** A question Home's coordinator proposed for a private specialist. */
export interface HandoffProposal {
  id: string;
  botId: string;
  name: string;
  question: string;
  status: 'pending' | 'approved' | 'declined';
  /** The consult an approval started. */
  chatId: string | null;
  /** The message that consult's answer belongs under, when the approval named one. */
  messageId?: string;
  /** Where the bot lives, when that is another worker. The app asks it there and reports the chat. */
  elsewhere?: HandoffElsewhere;
}

/** A bot's worker and project there, by the IDs of the app that wrote to the coordinator. */
export interface HandoffElsewhere {
  workerId: string;
  workerName: string;
  projectId: string;
  /** The Home there that the approval named. */
  homeChatId?: string;
}

/** How My Work hands its text to a project coordinator. */
export type HandoffMode = 'ask' | 'continue' | 'delegate';

export interface HandoffRequest extends ProjectContext {
  requestId: string;
  homeChatId: string;
  projectId: string;
  mode: HandoffMode;
  text: string;
}

export interface AssistantHandoff {
  projectId: string;
  projectName: string;
  botName: string;
  chatId: string;
  mode: HandoffMode;
  text: string;
}
