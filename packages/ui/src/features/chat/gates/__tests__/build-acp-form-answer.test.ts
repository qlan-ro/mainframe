/** A question card's answer as form content: each field gets the value type its schema asks for. */
import { expect, it } from 'vitest';
import type { ControlResponse } from '@qlan-ro/mainframe-types';
import { buildAcpFormAnswer } from '../build-acp-form-answer';

const choices = (...labels: string[]) => labels.map((label) => ({ label }));
const ask = (question: object, field: { field: string; other?: string }, properties: object = {}) => ({
  control: {
    requestId: 'q',
    toolName: 'AskUserQuestion',
    toolUseId: 'tu',
    input: { questions: [{ id: 'k', question: 'Which?', ...question }] },
    suggestions: [],
  },
  fields: [field],
  properties: properties as Record<string, unknown>,
});
const answered = (selection: { options: string[]; other?: string } | undefined): ControlResponse => ({
  requestId: 'q',
  toolUseId: 'tu',
  behavior: 'allow',
  questionAnswers: selection ? { k: selection } : {},
});

it.each<[string, ReturnType<typeof ask>, ControlResponse, object]>([
  [
    'a choice, as the value its field offers',
    ask(
      {
        options: [
          { label: 'Yes', value: true },
          { label: 'No', value: false },
        ],
      },
      { field: 'k' },
    ),
    answered({ options: ['No'] }),
    { action: 'accept', content: { k: false } },
  ],
  [
    'several choices, as a list',
    ask({ options: choices('A', 'B', 'C'), multiSelect: true }, { field: 'k' }),
    answered({ options: ['A', 'C'] }),
    { action: 'accept', content: { k: ['A', 'C'] } },
  ],
  [
    'typed text beside the choices, in its own field',
    ask({ options: choices('A') }, { field: 'k', other: 'k_other' }),
    answered({ options: [], other: '  mine ' }),
    { action: 'accept', content: { k_other: 'mine' } },
  ],
  [
    'typed text for a question without choices, as the answer',
    ask({ options: [] }, { field: 'k' }, { k: { type: 'string' } }),
    answered({ options: [], other: '42' }),
    { action: 'accept', content: { k: '42' } },
  ],
  [
    'a typed number for a number field, as a number',
    ask({ options: [] }, { field: 'k' }, { k: { type: 'integer' } }),
    answered({ options: [], other: '42' }),
    { action: 'accept', content: { k: 42 } },
  ],
  [
    'a skipped question, as nothing',
    ask({ options: choices('A') }, { field: 'k' }),
    answered(undefined),
    { action: 'accept', content: {} },
  ],
  [
    'the whole request skipped, as a decline',
    ask({ options: choices('A') }, { field: 'k' }),
    { requestId: 'q', toolUseId: 'tu', behavior: 'deny' },
    { action: 'decline' },
  ],
])('sends %s', (_name, form, response, expected) => {
  expect(buildAcpFormAnswer(form, response)).toEqual(expected);
});
