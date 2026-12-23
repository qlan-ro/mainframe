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
  ['a temporary chat', { temporary: true, projectless: true }, 'Temporary chats can’t be handed off'],
  ['an automation chat', { automation: true }, 'Automation chats can’t be handed off'],
  ['a chat without a project', { projectless: true }, 'Only chats in a project can be handed off'],
  ['a chat that already went', { handedTo: 'Olivia', connected: false }, 'Already handed off to Olivia'],
  ['an offline worker', { connected: false, running: true }, 'Hand off when its worker is online'],
  ['an open offer', { offered: { to: 'Olivia', accepted: false } }, 'Waiting for Olivia to take over'],
  ['an accepted offer', { offered: { to: 'Olivia', accepted: true } }, 'Olivia is taking over'],
  ['a pending question', { waiting: true, running: true }, 'Answer the agent, then hand off'],
  ['a running agent', { running: true }, 'Hand off when the agent is idle'],
  ['nowhere to go', { hasTarget: false }, 'Connect another worker or invite someone to the project first'],
  ['nowhere to go without Cloud', { hasTarget: false, canInvite: false }, 'Connect another worker first'],
])('says why not: %s', (_, facts, reason) => {
  expect(handOffBlock({ ...ready, ...facts })).toBe(reason);
});
