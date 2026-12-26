import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { compile } from 'tailwindcss';
import type { GateSource } from '../use-gate-queue';
import { arm, asker, click, composerDraft, gate, reply, show } from './gate-fixture';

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
  expect(byId('chat-question-submit')).toBeDisabled();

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
  expect(byId('chat-question-next')).toBeDisabled();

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
  expect(byId('chat-question-next')).toBeEnabled();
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
  const { next } = show(front);
  const reconnect = (again = front) => {
    next(undefined);
    expect(screen.queryByTestId('chat-question-gate')).toBeNull();
    next(again);
    arm();
  };
  click('chat-question-option-0-MP4');
  type('or a GIF');
  reconnect();
  expect(byId('chat-question-other-input-0')).toHaveValue('or a GIF');
  expect(screen.getByRole('radio', { name: 'MP4' })).not.toBeChecked();

  click('chat-question-next');
  click('chat-question-option-1-b');
  fireEvent.change(byId('chat-question-other-input-1'), { target: { value: 'matte' } });
  reconnect();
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

it('ignores a number as soon as the composer has text, including a space', () => {
  ask([FORMAT]);
  const footer = byId('chat-thread');
  footer.setAttribute('data-chat-footer', '');
  const input = document.createElement('textarea');
  input.setAttribute('data-mf-composer-input', '');
  footer.append(input);
  const choice = screen.getByRole('radio', { name: 'MP4' });
  choice.focus();
  input.value = ' ';
  fireEvent.keyDown(choice, { key: '2' });
  expect(screen.getByRole('radio', { name: 'GIF' })).not.toBeChecked();
  expect(reply).not.toHaveBeenCalled();
});

describe('the keyboard when a question opens', () => {
  const field = () => {
    const input = document.createElement('textarea');
    input.setAttribute('data-mf-composer-input', '');
    document.body.append(input);
    input.focus();
    return input;
  };
  afterEach(() => {
    composerDraft.written = false;
    document.querySelectorAll('body > textarea, body > button').forEach((element) => element.remove());
  });

  it('moves from an empty message box to the first answer and back on a letter', () => {
    const input = field();
    ask([FORMAT]);
    const first = screen.getByRole('radio', { name: 'MP4' });
    expect(first).toHaveFocus();

    fireEvent.keyDown(first, { key: 'a' });
    expect(input).toHaveFocus();
  });

  it.each([
    ['shows', 'without', false],
    ['hides', 'with', true],
  ] as const)('%s shortcuts on a focused question %s a draft', async (_, _when, written) => {
    composerDraft.written = written;
    ask([FORMAT]);
    screen.getByRole('radio', { name: 'MP4' }).focus();
    const card = byId('chat-question-gate');
    const { build } = await compile('@tailwind utilities;');
    const sheet = document.createElement('style');
    sheet.textContent = build([...card.classList]);
    card.append(sheet);

    for (const digit of ['1', '2']) {
      const shortcut = screen.getByText(digit);
      if (written) expect(shortcut).not.toBeVisible();
      else expect(shortcut).toBeVisible();
    }
  });

  it('stays with a message being written, and with anything else that has it', () => {
    composerDraft.written = true;
    const input = field();
    const view = ask([FORMAT]);
    expect(input).toHaveFocus();
    view.next(undefined);

    composerDraft.written = false;
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    view.next(gate({ questions: [TAGS] }, { toolName: 'AskUserQuestion', id: 'r2' }));
    arm();
    expect(other).toHaveFocus();
  });
});
