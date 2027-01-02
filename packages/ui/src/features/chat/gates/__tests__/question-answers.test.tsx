/** What the question card sends is what it shows as chosen, and only what the agent can take. */
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { arm, click, gate, reply, show } from './gate-fixture';

const FORMAT = { question: 'Pick a format', options: [{ label: 'MP4' }, { label: 'GIF' }] };
const TAGS = { question: 'Pick tags', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] };
/** A form of Antigravity: each question carries its field's schema. */
const ROOM = { id: 'room', question: 'Room?', options: [{ label: 'A' }], schema: { type: 'string' }, required: true };
const NIGHTS = { id: 'nights', question: 'Nights?', options: [], schema: { type: 'integer' }, required: false };

const ask = (questions: unknown, chatId = 'chat-1') =>
  show(gate({ questions }, { toolName: 'AskUserQuestion', chatId }));
const other = (index: number) => screen.queryByTestId(`chat-question-other-input-${index}`);
const type = (index: number, value: string) => fireEvent.change(other(index)!, { target: { value } });
const sent = () => reply.mock.calls.map(([response]) => response.updatedInput?.answers ?? response.behavior);

beforeEach(() => {
  reply.mockClear();
});

it('clicking back into a typed answer chooses it instead of the option', () => {
  ask([FORMAT]);
  type(0, 'GIF, and loop it');
  click('chat-question-option-0-MP4');
  fireEvent.mouseDown(other(0)!);

  expect(screen.getByRole('radio', { name: 'MP4' })).not.toBeChecked();
  expect(other(0)).toHaveValue('GIF, and loop it');
  click('chat-question-submit');
  expect(sent()).toEqual([{ 'Pick a format': 'GIF, and loop it' }]);
});

it.each([
  ['one answer', FORMAT],
  ['several answers', TAGS],
])('the text of a skipped question with %s is not sent after the card was away', (_kind, first) => {
  const front = gate({ questions: [first, { ...FORMAT, question: 'And then?' }] }, { toolName: 'AskUserQuestion' });
  const { next } = show(front);
  type(0, 'never mind');
  click('chat-question-skip-one');
  click('chat-question-option-1-GIF');
  next(undefined);
  next(front);
  arm();
  click('chat-question-submit');
  expect(sent()).toEqual([]);
  click('chat-question-skip-one');
  click('chat-question-submit');
  expect(sent()).toEqual([{ 'And then?': 'GIF' }]);
});

it.each([
  ['a form’s fixed choices', ROOM, false],
  ['choices Codex marks as the only answers', { ...FORMAT, isOther: false }, false],
  ['a form’s number', NIGHTS, true],
  ['any other question', FORMAT, true],
])('for %s, a typed answer is offered only when the agent can take it', (_what, question, offered) => {
  ask([question]);
  expect(other(0) !== null).toBe(offered);
});

it('a required question can’t be left out, only the whole form', () => {
  ask([NIGHTS, ROOM]);
  type(0, '2');
  click('chat-question-next');
  expect(screen.getByTestId('chat-question-skip-one')).not.toBeVisible();
  click('chat-question-submit');
  expect(sent()).toEqual([]);

  expect(screen.getByTestId('chat-question-skip')).toHaveTextContent('Skip all');
  click('chat-question-skip');
  expect(sent()).toEqual(['deny']);
});

it.each([
  ['integer', 'two', '2', 'Enter a whole number.'],
  ['integer', '2.5', '-2', 'Enter a whole number.'],
  ['integer', '9007199254740993', '9007199254740991', 'Enter a whole number.'],
  ['number', 'two', '2.5', 'Enter a number.'],
])('a field for a %s refuses %j in the card and takes %j', (kind, wrong, right, says) => {
  ask([{ ...NIGHTS, schema: { type: kind } }, FORMAT]);
  type(0, wrong);
  expect(screen.getByRole('alert')).toHaveTextContent(says);
  click('chat-question-skip');
  click('chat-question-next');
  expect(sent()).toEqual([]);
  expect(other(0)).toBeVisible();

  type(0, right);
  expect(screen.queryByRole('alert')).toBeNull();
  click('chat-question-skip');
  expect(sent()).toEqual([{ nights: right }]);
});

it.each([
  ['no choices at all', [{ question: 'Which branch?', options: null }]],
  ['choices as plain text', [{ question: 'Which branch?', options: 'main, topic' }]],
  ['a choice without a name', [{ question: 'Which branch?', options: [{ description: 'x' }, null] }]],
])('a question with %s takes a typed answer', (_what, questions) => {
  ask(questions);
  type(0, 'topic');
  click('chat-question-submit');
  expect(sent()).toEqual([{ 'Which branch?': 'topic' }]);
});

it.each([['Which branch?'], [[null]], [[{ question: 7, header: {} }]]])(
  'questions sent as %j can be skipped',
  (raw) => {
    ask(raw);
    click('chat-question-skip');
    expect(sent()).toEqual(['deny']);
  },
);
