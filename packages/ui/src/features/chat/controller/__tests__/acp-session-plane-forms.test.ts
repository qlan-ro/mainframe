/** A question form: shown as the question card its request carries, answered with its fields' content. */
import { expect, it, vi } from 'vitest';
import type { ControlResponse } from '@qlan-ro/mainframe-types';
import { attachedRig } from './acp-plane-kit';
import { CHAT_ID } from './acp-test-kit';

const questions = [{ id: 'pick', question: 'Which one?', options: [{ label: 'A' }, { label: 'B' }] }];
const control = {
  requestId: 'q1',
  toolName: 'AskUserQuestion',
  toolUseId: 'tu-q',
  input: { questions },
  suggestions: [],
};
const FIELDS = { controlRequest: control, questionFields: [{ field: 'pick', other: 'pick_other' }] };
const form = (sessionId: string, meta: object = FIELDS) => ({
  mode: 'form' as const,
  sessionId,
  message: 'Which one?',
  requestedSchema: {
    type: 'object' as const,
    properties: { pick: { type: 'string' }, pick_other: { type: 'string' } },
  },
  _meta: { '_mainframe.dev': meta },
});

it('shows a question form as the question card and answers it with the picked choice', async () => {
  const { client, plane, events } = await attachedRig();
  client.emitElicitationRequest('gate-q1', form('other-chat'));
  client.emitElicitationRequest('gate-q1', form(CHAT_ID));
  expect(events).toEqual([
    { type: 'permission.requested', requestId: 'q1', request: control, options: [], synthesizedRequest: false },
  ]);

  const answer: ControlResponse = {
    requestId: 'q1',
    toolUseId: 'tu-q',
    behavior: 'allow',
    updatedInput: { questions, answers: { pick: 'B' } },
    questionAnswers: { pick: { options: ['B'] } },
  };
  plane.replyToPermission(answer);

  expect(client.elicitationCalls).toEqual([{ id: 'gate-q1', response: { action: 'accept', content: { pick: 'B' } } }]);
  expect(client.respondCalls).toEqual([]);
  expect(events).toContainEqual({ type: 'permission.resolved', requestId: 'q1' });
});

it('cancels a form that carries no question to show, and shows nothing', async () => {
  const { client, events } = await attachedRig();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

  client.emitElicitationRequest('gate-q1', form(CHAT_ID, { questionFields: [] }));

  expect(client.elicitationCalls).toEqual([{ id: 'gate-q1', response: { action: 'cancel' } }]);
  expect(events).toEqual([]);
  expect(warn).toHaveBeenCalledOnce();
});
