import type { BotDirectory, ProjectBot } from '@qlan-ro/mainframe-types';

export function makeBot(over: Partial<ProjectBot> & { id: string; name: string }): ProjectBot {
  return {
    coordinator: false,
    instructions: '',
    skills: [],
    delegation: 'ask',
    adapterId: 'claude',
    model: null,
    chatId: null,
    shared: false,
    personal: false,
    memory: '',
    removedAt: null,
    ...over,
  };
}

export const coordinator = makeBot({ id: 'coordinator', name: 'Coordinator', coordinator: true, chatId: 'home' });
export const iris = makeBot({ id: 'iris', name: 'Iris', instructions: 'Check the palette.', model: 'opus' });
export const finch = makeBot({
  id: 'finch',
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
