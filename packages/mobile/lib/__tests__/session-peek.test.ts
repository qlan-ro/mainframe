import { expect, it } from 'vitest';
import type { Chat, ControlRequest } from '@qlan-ro/mainframe-types';
import { peekChat, peekRequest } from '../session-peek';

const ask = (input: Record<string, unknown>) => peekRequest({ input } as ControlRequest);

it.each([
  {
    name: 'a question with its answers',
    input: {
      questions: [{ question: 'Which form?', options: [{ label: 'Old' }, { label: 'New' }] }, { question: 'When?' }],
    },
    peek: { text: ['Which form?', 'And 1 more question'], options: ['Old', 'New'] },
  },
  {
    name: 'a plan as text',
    input: { plan: '# Plan\n\n**First** the form' },
    peek: { text: ['Plan', 'First the form'] },
  },
  {
    name: 'a command with its note',
    input: { command: 'pnpm test', description: 'Run the tests' },
    peek: { text: ['pnpm test', 'Run the tests'] },
  },
])('shows $name', ({ input, peek }) => expect(ask(input)).toEqual(peek));

it('says why a failed session stopped, not what it answered before', () => {
  const chat = { lastAnswer: 'Done.', failedAt: '2026-12-07', failureReason: 'Lost its connection' } as Chat;
  expect(peekChat(chat, true)).toEqual({ text: ['Lost its connection'] });
  expect(peekChat(chat, false)).toEqual({ text: ['Done.'] });
  expect(peekChat({ ...chat, outcome: 'Fixed.' }, false)).toEqual({ text: ['Fixed.'] });
});
