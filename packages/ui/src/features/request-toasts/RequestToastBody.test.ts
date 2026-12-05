/** A toast's inline answer keys the question as the gate does (`answerKey`). */
import { describe, expect, it, vi } from 'vitest';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { describeGate } from './RequestToastBody';

const entry = (question: Record<string, unknown>): ChatPermissionEntry => ({
  requestId: 'req-1',
  askedAt: 0,
  options: [],
  request: {
    requestId: 'req-1',
    toolName: 'AskUserQuestion',
    toolUseId: 'call-1',
    input: { questions: [question] },
    suggestions: [],
  },
});

const answerWith = (question: Record<string, unknown>) => {
  const reply = vi.fn();
  void describeGate(entry(question), reply, 'chat-1').actions[0]!.run();
  return reply.mock.calls[0]![0];
};

describe('describeGate', () => {
  it('answers a Codex question under its id', () => {
    const sent = answerWith({ id: 'env', question: 'Which environment?', options: [{ label: 'Prod' }] });
    expect(sent.updatedInput.answers).toEqual({ env: 'Prod' });
    expect(sent.questionAnswers).toEqual({ env: { options: ['Prod'] } });
  });

  it('answers a Claude question under its text', () => {
    const sent = answerWith({ question: 'Which environment?', options: [{ label: 'Prod' }] });
    expect(sent.updatedInput.answers).toEqual({ 'Which environment?': 'Prod' });
    expect(sent.questionAnswers).toEqual({ 'Which environment?': { options: ['Prod'] } });
  });
});
