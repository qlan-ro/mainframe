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
