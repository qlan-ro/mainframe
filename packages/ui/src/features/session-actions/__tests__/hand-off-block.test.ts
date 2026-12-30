import { expect, it } from 'vitest';
import { handOffBlock, type HandOffFacts } from '../hand-off-block';

const ready: HandOffFacts = {
  connected: true,
  bot: false,
  temporary: false,
  projectless: false,
  automation: false,
  waiting: false,
  running: false,
  hasTarget: true,
  canInvite: true,
};

it('lets an idle project chat go when there is somewhere to go', () => {
  expect(handOffBlock(ready)).toBeUndefined();
});

it.each<[string, Partial<HandOffFacts>, string]>([
  ['a bot chat', { bot: true }, 'Bot chats stay on their worker'],
  ['a temporary chat', { temporary: true, projectless: true }, 'Temporary sessions can’t be handed off'],
  ['an automation chat', { automation: true }, 'Automation sessions can’t be handed off'],
  ['a chat without a project', { projectless: true }, 'Only sessions in a project can be handed off'],
  ['a chat that already went', { handedTo: 'Olivia', connected: false }, 'Already handed off to Olivia'],
  ['a chat on its way', { movingTo: 'Studio', connected: false }, 'Moving to Studio'],
  ['an offline worker', { connected: false, running: true }, 'Hand off when its worker is online'],
  ['an accepted offer', { takingOver: 'Olivia' }, 'Olivia is taking over'],
  ['a pending question', { waiting: true, running: true }, 'Answer the agent, then hand off'],
  ['a running agent', { running: true }, 'Hand off when the agent is idle'],
  ['nowhere to go', { hasTarget: false }, 'Connect another worker or invite someone to the project first'],
  ['nowhere to go without Cloud', { hasTarget: false, canInvite: false }, 'Connect another worker first'],
])('says why not: %s', (_, facts, reason) => {
  expect(handOffBlock({ ...ready, ...facts })).toBe(reason);
});
