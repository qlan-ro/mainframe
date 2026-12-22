import type { FileReference } from './acp/extensions-prompt.js';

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
  personal?: boolean;
  /** What the bot remembers. Only its own turns may read it. */
  memory: string;
  /** Set once the bot is removed. Its conversations stay readable. */
  removedAt: string | null;
}

/** What a member edits on one bot in one save, checked against the last read values. */
export interface BotEdit {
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
}

/** What a member edits on one private specialist. */
export interface BotSettings {
  instructions: string;
  delegation: ProjectBot['delegation'];
}

/** A save of a specialist's settings over the ones the member last read. */
export interface BotSettingsUpdate extends BotSettings {
  previous: BotSettings;
}

export interface ProjectInstructions {
  revision: number;
  projectInstructions: string;
  myInstructions: string;
}

export interface BotDirectory extends ProjectInstructions {
  bots: ProjectBot[];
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

export interface ConsultRequest {
  requestId: string;
  /** The chat that asks. */
  homeChatId: string;
  /** The message in that chat the answer belongs under. */
  messageId?: string;
  question: string;
  draft?: ConsultDraft;
  /** One file the member chose for this consult; it reaches that turn only. */
  fileReference?: FileReference;
}

export interface HomeConsult {
  botId: string;
  name: string;
  chatId: string;
  question: string;
  /** The message the question was asked from, when the chat named one. */
  messageId?: string;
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
}

/** How My Work hands its text to a project coordinator. */
export type HandoffMode = 'ask' | 'continue' | 'delegate';

export interface HandoffRequest {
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
