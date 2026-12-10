import { expect, it, vi } from 'vitest';
import { describeGate } from './RequestToastBody';

const question = { question: 'Which environment?', options: [{ label: 'Prod' }] };

function gate(...questions: object[]) {
  const request = {
    requestId: 'r',
    toolName: 'AskUserQuestion',
    toolUseId: 't',
    input: { questions },
    suggestions: [],
  };
  const reply = vi.fn();
  return { reply, ...describeGate({ requestId: 'r', askedAt: 0, options: [], request }, reply, 'chat-1') };
}

it.each([
  ['Codex', 'id', { ...question, id: 'env' }, 'env'],
  ['Claude', 'text', question, 'Which environment?'],
])('answers a %s question under its %s', (_provider, _field, asked, key) => {
  const { actions, reply } = gate(asked);
  void actions[0]!.run();
  expect(reply.mock.calls[0]![0]).toMatchObject({
    updatedInput: { answers: { [key]: 'Prod' } },
    questionAnswers: { [key]: { options: ['Prod'] } },
  });
});

it.each([
  ['one single-select question', [question], ['Prod', 'Open session']],
  ['a multi-select question', [{ ...question, multiSelect: true }], ['Open session']],
  ['two questions', [question, question], ['Open session']],
  ['a question without choices', [{ ...question, options: [] }], ['Open session']],
])('offers %s these actions: %j', (_name, questions, labels) => {
  expect(gate(...questions).actions.map((action) => action.label)).toEqual(labels);
});
