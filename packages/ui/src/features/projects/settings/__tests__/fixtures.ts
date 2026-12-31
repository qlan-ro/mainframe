import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';

export function makeBot(over: Partial<ProjectBot> & { id: string; name: string }): ProjectBot {
  return {
    projectId: 'p',
    coordinator: false,
    face: 'pip',
    instructions: '',
    skills: [],
    delegation: 'ask',
    adapterId: 'claude',
    model: null,
    chatId: null,
    shared: false,
    memory: '',
    removedAt: null,
    ...over,
  };
}

export const coordinator = makeBot({ id: 'coordinator', name: 'Coordinator', coordinator: true, chatId: 'home' });
export const iris = makeBot({
  id: 'iris',
  name: 'Iris',
  instructions: 'Check the palette.',
  model: 'opus',
  face: 'milo',
});
export const finch = makeBot({
  id: 'finch',
  face: 'dash',
  name: 'Finch',
  instructions: 'Review designs.',
  memory: 'Skips icons.',
  chatId: 'direct',
});

export const listing = (...bots: ProjectBot[]): BotDirectory => ({
  revision: 1,
  projectInstructions: 'Write in British English.',
  myInstructions: 'Reasons last.',
  bots,
  removed: [],
  coordinatorRevision: 0,
});

export const claude = { id: 'claude', name: 'Claude', installed: true, models: [{ id: 'opus', label: 'Opus 4.8' }] };
