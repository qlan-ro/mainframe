export interface ProjectBot {
  id: string;
  name: string;
  coordinator: boolean;
  instructions: string;
  skills: string[];
  delegation: 'ask' | 'manual';
  adapterId: string | null;
  model: string | null;
  chatId: string | null;
  shared: boolean;
}

export interface ProjectInstructions {
  revision: number;
  projectInstructions: string;
  myInstructions: string;
}

export interface BotDirectory extends ProjectInstructions {
  bots: ProjectBot[];
}

export interface NewProjectBot {
  name: string;
  instructions: string;
  adapterId: string;
  model?: string;
  skills?: string[];
  delegation?: ProjectBot['delegation'];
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
  homeChatId: string;
  question: string;
  draft?: ConsultDraft;
}

export interface HomeConsult {
  botId: string;
  name: string;
  chatId: string;
  question: string;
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
