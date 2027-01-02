import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { waitForAnswer } from '@/lib/api/chats';
import type { GateSource } from '../use-gate-queue';
import { arm, asker, click, gate, reply, show } from './gate-fixture';

vi.mock('@/lib/api/chats', () => ({ waitForAnswer: vi.fn(async () => {}) }));
vi.mock('../../runtime/chat-extras', async (original) => ({
  ...(await original<object>()),
  useChatExtrasSelector: (select: (extras: object) => unknown) => select({ port: 1 }),
}));

const FORMAT = { question: 'Pick a format', options: [{ label: 'MP4' }, { label: 'GIF' }] };
const TAGS = { question: 'Pick tags', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] };
/** Codex may ask the same text twice, under its own ids. */
const ENVS = [{ label: 'Staging' }, { label: 'Prod' }];
const TWINS = ['deploy_env', 'test_env'].map((id) => ({ id, question: 'Which environment?', options: ENVS }));

const ids = { requestId: 'r1', toolUseId: 'tu-r1', toolName: 'AskUserQuestion' };
const ask = (questions: object[], from: GateSource | null = null, more = 0) =>
  show(gate({ questions }, { toolName: 'AskUserQuestion', from }), more);
const answered = (questions: object[], answers: object, questionAnswers: object) => [
  [{ ...ids, behavior: 'allow', updatedInput: { questions, answers }, questionAnswers }],
];

const byId = (testId: string) => screen.getByTestId(testId);
const values = (role: 'radio' | 'checkbox') => screen.getAllByRole<HTMLInputElement>(role).map((input) => input.value);
const type = (value: string) => fireEvent.change(byId('chat-question-other-input-0'), { target: { value } });

it('asks one question by name, and sends the chosen option', () => {
  ask([FORMAT]);
  expect(byId('chat-question-text').tagName).toBe('H3');
  expect(screen.getByRole('group', { name: 'Pick a format' }).tagName).toBe('FIELDSET');
  expect(values('radio')).toEqual(['MP4', 'GIF']);
  // Notes go in "Other": there is no field of their own.
  expect(screen.getAllByRole('textbox')).toEqual([byId('chat-question-other-input-0')]);
  expect(byId('chat-question-skip').textContent).toBe('Skip');
  expect(screen.queryByTestId('chat-question-skip-one')).toBeNull();
  expect(byId('chat-question-next')).not.toBeVisible();
  expect(byId('chat-question-submit')).toBeVisible();
  expect(byId('chat-question-submit')).toHaveAccessibleDescription('Answer this question first');

  click('chat-question-option-0-MP4');
  expect(screen.getByRole('radio', { name: 'MP4' })).toBeChecked();
  click('chat-question-submit');

  expect(reply.mock.calls).toStrictEqual(
    answered([FORMAT], { 'Pick a format': 'MP4' }, { 'Pick a format': { options: ['MP4'] } }),
  );
});

it.each<[string | null, object, GateSource | null, number]>([
  [null, FORMAT, null, 0],
  ['Format', { ...FORMAT, header: 'Format' }, null, 0],
  ['Tags · select all that apply', { ...TAGS, header: 'Tags' }, null, 0],
  ['Format · reviewer · Review the diff', { ...FORMAT, header: 'Format' }, asker('reviewer', 'Review the diff'), 0],
  ['a⟨U+202E⟩b · c⟨U+200B⟩d · 2 more waiting', FORMAT, asker('a\u202Eb', 'c\u200Bd'), 2],
])('the line under the question reads %j', (line, question, from, more) => {
  ask([question], from, more);

  expect(screen.queryByTestId('chat-question-context')?.textContent ?? null).toBe(line);
  if (from) expect(byId('chat-question-context').querySelector('[dir=ltr]')).toHaveClass('stored-order');
});

it('spells out what hides in the agent’s words and tags its pick, and answers with them as written', () => {
  const yes = 'Ye\u200Bs (Recommended)';
  const question = {
    question: 'Delete \u202Egnihton\u202C?',
    header: 'Cle\u200Ban',
    options: [{ label: yes, description: 'all\u2066' }, { label: 'No' }],
  };
  ask([question]);
  expect(screen.getByRole('group', { name: 'Delete ⟨U+202E⟩gnihton⟨U+202C⟩?' })).toBeInTheDocument();
  expect(byId('chat-question-context').textContent).toBe('Cle⟨U+200B⟩an');
  expect(byId(`chat-question-option-0-${yes}`)).toHaveTextContent('Ye⟨U+200B⟩sRecommendedall⟨U+2066⟩');
  expect(byId(`chat-question-option-0-${yes}-recommended`)).toHaveTextContent('Recommended');
  expect(screen.queryByTestId('chat-question-option-0-No-recommended')).toBeNull();

  click(`chat-question-option-0-${yes}`);
  click('chat-question-submit');

  expect(reply.mock.calls).toStrictEqual(
    answered([question], { [question.question]: yes }, { [question.question]: { options: [yes] } }),
  );
});

it('keeps a multi-select’s options and its typed answer apart', () => {
  ask([TAGS]);
  expect(values('checkbox')).toEqual(['a', 'b']);

  type('a, matte');
  click('chat-question-option-0-b');
  click('chat-question-submit');

  expect(reply.mock.calls).toStrictEqual(
    answered([TAGS], { 'Pick tags': ['b', 'a, matte'] }, { 'Pick tags': { options: ['b'], other: 'a, matte' } }),
  );
});

it('a typed answer takes the place of a single choice', () => {
  ask([FORMAT]);
  click('chat-question-option-0-MP4');

  type('GIF, and loop it');
  expect(screen.getByRole('radio', { name: 'MP4' })).not.toBeChecked();
  click('chat-question-submit');

  const other = 'GIF, and loop it';
  expect(reply.mock.calls).toStrictEqual(
    answered([FORMAT], { 'Pick a format': other }, { 'Pick a format': { options: [], other } }),
  );
});

it('asks several questions one at a time, and keys the answers by Codex’s ids', () => {
  ask(TWINS);
  expect(screen.getByText('1 of 2')).toBeInTheDocument();
  expect(byId('chat-question-submit')).not.toBeVisible();
  expect(byId('chat-question-next')).toBeVisible();
  expect(byId('chat-question-next')).toHaveAttribute('aria-disabled', 'true');

  click('chat-question-option-0-Prod');
  click('chat-question-next');
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
    'Back',
    'Skip question',
    'Send 1 answer',
  ]);
  expect(byId('chat-question-option-0-Prod')).not.toBeVisible();
  expect(byId('chat-question-option-1-Prod')).toBeVisible();
  expect(byId('chat-question-submit')).toBeVisible();

  click('chat-question-back');
  expect(byId('chat-question-next')).not.toHaveAttribute('aria-disabled');
  click('chat-question-next');
  click('chat-question-option-1-Staging');
  click('chat-question-submit');

  expect(reply.mock.calls).toStrictEqual(
    answered(
      TWINS,
      { deploy_env: 'Prod', test_env: 'Staging' },
      { deploy_env: { options: ['Prod'] }, test_env: { options: ['Staging'] } },
    ),
  );
});

it('leaves out a question skipped on its own', () => {
  ask([TAGS, FORMAT]);
  expect(byId('chat-question-skip').textContent).toBe('Skip all');

  click('chat-question-skip-one');
  click('chat-question-option-1-GIF');
  click('chat-question-submit');

  expect(reply.mock.calls).toStrictEqual(
    answered([TAGS, FORMAT], { 'Pick a format': 'GIF' }, { 'Pick a format': { options: ['GIF'] } }),
  );
});

it.each([
  ['Skip', [FORMAT], ['chat-question-skip']],
  ['Skip after choosing', [FORMAT], ['chat-question-option-0-GIF', 'chat-question-skip']],
  ['Skip all before choosing', [TAGS, FORMAT], ['chat-question-skip']],
  ['every question skipped on its own', [TAGS, FORMAT], ['chat-question-skip-one', 'chat-question-skip-one']],
])('%s refuses the request', async (_how, questions, clicks) => {
  ask(questions);

  clicks.forEach(click);

  await vi.waitFor(() => expect(reply.mock.calls).toStrictEqual([[{ ...ids, behavior: 'deny' }]]));
});

it('keeps the selected tags when skipping the rest', () => {
  ask([TAGS, FORMAT]);
  click('chat-question-option-0-a');
  expect(byId('chat-question-skip')).toHaveTextContent('Skip the rest');
  click('chat-question-skip');
  expect(reply.mock.calls).toStrictEqual(
    answered([TAGS, FORMAT], { 'Pick tags': ['a'] }, { 'Pick tags': { options: ['a'] } }),
  );
});

it('a number key picks the option with that shortcut', () => {
  ask([FORMAT]);
  const mp4 = screen.getByRole('radio', { name: 'MP4' });
  mp4.focus();

  fireEvent.keyDown(mp4, { key: '2' });

  expect(screen.getByRole('radio', { name: 'GIF' })).toBeChecked();
  expect(byId('chat-question-option-0-GIF')).toHaveAttribute('data-shortcut', '2');
});

it('keeps what was chosen and typed when the connection drops and the daemon asks again', () => {
  const questions = [FORMAT, TAGS];
  const front = gate({ questions }, { toolName: 'AskUserQuestion', chatId: 'dropped' });
  const asking = (requestId: string) => {
    const request = { ...front.entry.request, requestId };
    return { ...front, key: requestId, entry: { ...front.entry, requestId, request } };
  };
  const { next } = show(asking('before'));
  const reconnect = (requestId: string) => {
    next(undefined);
    expect(screen.queryByTestId('chat-question-gate')).toBeNull();
    next(asking(requestId));
    arm();
  };
  click('chat-question-option-0-MP4');
  type('or a GIF');
  reconnect('after');
  expect(byId('chat-question-other-input-0')).toHaveValue('or a GIF');
  expect(screen.getByRole('radio', { name: 'MP4' })).not.toBeChecked();

  click('chat-question-next');
  click('chat-question-option-1-b');
  fireEvent.change(byId('chat-question-other-input-1'), { target: { value: 'matte' } });
  reconnect('last');
  expect(screen.getByText('2 of 2')).toBeInTheDocument();
  click('chat-question-submit');
  expect(reply.mock.calls[0]![0].updatedInput).toMatchObject({
    answers: { 'Pick a format': 'or a GIF', 'Pick tags': ['b', 'matte'] },
  });
});

it('starts empty for another question under the same request id', () => {
  const asking = (question: object) =>
    gate({ questions: [question] }, { toolName: 'AskUserQuestion', chatId: 'renumbered' });
  const { next } = show(asking(FORMAT));
  type('GIF');
  next(undefined);
  next(asking({ ...FORMAT, question: 'Pick another format' }));
  expect(byId('chat-question-other-input-0')).toHaveValue('');
});

it('takes a number on the card while the message box has text', () => {
  ask([FORMAT]);
  const footer = byId('chat-thread');
  footer.setAttribute('data-chat-footer', '');
  const input = document.createElement('textarea');
  input.setAttribute('data-mf-composer-input', '');
  footer.append(input);
  const choice = screen.getByRole('radio', { name: 'MP4' });
  choice.focus();
  input.value = 'A long answer';
  fireEvent.keyDown(choice, { key: '2' });
  expect(screen.getByRole('radio', { name: 'GIF' })).toBeChecked();
});

const PICKED = { question: 'Pick a size', options: [{ label: 'S (Recommended)' }, { label: 'L' }] };
it.each([
  ['it goes on with the recommended one.', [PICKED]],
  ['the agent decides itself.', [FORMAT]],
  ['it goes on with the recommended ones and decides the rest.', [PICKED, FORMAT]],
])('in Unattended says that without an answer %s Wait for me stops it', (what, questions) => {
  show(gate({ questions }, { toolName: 'AskUserQuestion', goesOnAt: new Date(2027, 0, 4, 14, 14).getTime() }));
  expect(byId('chat-question-clock').textContent).toMatch(/^No answer by (14:14|2:14.PM): /);
  expect(byId('chat-question-clock')).toHaveTextContent(what);
  click('chat-question-wait');
  expect(waitForAnswer).toHaveBeenLastCalledWith(1, 'chat-1', 'r1');
});

it('shows no clock for a question that waits', () => {
  ask([PICKED]);
  expect(screen.queryByTestId('chat-question-clock')).toBeNull();
});

it('beginning to answer stops the clock once, and so does an answer kept from before', () => {
  const front = gate({ questions: [FORMAT] }, { toolName: 'AskUserQuestion', chatId: 'back', goesOnAt: Date.now() });
  const waits = () => vi.mocked(waitForAnswer).mock.calls.length;
  const before = waits();
  const { next } = show(front);
  screen.getByRole('radio', { name: 'MP4' }).focus();
  expect(waits()).toBe(before);
  type('a');
  type('a GIF');
  click('chat-question-option-0-MP4');
  expect(waits()).toBe(before + 1);
  expect(waitForAnswer).toHaveBeenLastCalledWith(1, 'back', 'r1');

  next(undefined);
  next(front);
  expect(waits()).toBe(before + 2);
});

it('takes a typed answer when the question has no options', () => {
  const questions = [{ question: 'Which branch?' }];
  ask(questions);
  type('topic');
  click('chat-question-submit');
  expect(reply.mock.calls).toStrictEqual(
    answered(questions, { 'Which branch?': 'topic' }, { 'Which branch?': { options: [], other: 'topic' } }),
  );
});
