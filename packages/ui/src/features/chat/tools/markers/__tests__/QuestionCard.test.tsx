import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { TranscriptScopeProvider, type TranscriptScope } from '../../../messages/turn/transcript-scope';
import { QuestionCard } from '../QuestionCard';

const FORMAT = { question: 'Format?', header: 'Export', options: [{ label: 'MP4' }, { label: 'GIF' }] };
const TAGS = { question: 'Tags?', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] };
const SHIP = { question: 'Ship?', options: [{ label: 'Yes' }, { label: 'No' }] };

const call = (
  result: unknown,
  { questions = [FORMAT, TAGS] as object[], answers = undefined as object | undefined } = {},
) =>
  ({
    type: 'tool-call',
    toolCallId: 'q',
    toolName: 'AskUserQuestion',
    args: { questions, answers },
    result,
    status: { type: 'complete' },
    providerMetadata: { mainframe: { acpStatus: result === undefined ? 'in_progress' : 'completed' } },
  }) as unknown as ToolPart;
const inScope = (scope: Partial<TranscriptScope>, ...parts: ToolPart[]) => (
  <TranscriptScopeProvider value={{ rootThreadId: 'r', ancestors: [], pendingToolIds: new Set(), ...scope }}>
    {parts.map((part, index) => (
      <QuestionCard key={index} part={part} />
    ))}
  </TranscriptScopeProvider>
);
/** Each question of a card as drawn: what is checked, with the viewer's own words, then its note and how it stands. */
const drawn = (card = screen.getByTestId('chat-ask-card')) =>
  within(card)
    .getAllByTestId('chat-ask-question')
    .map((page) => {
      const own = within(page).queryByText('Your answer')?.previousElementSibling?.textContent;
      const checked = [...page.querySelectorAll<HTMLInputElement>('input:checked')].map(({ value }) =>
        value === '__own_answer__' ? `Written by you: ${own}` : value,
      );
      const said = ['chat-ask-answer-notes', 'chat-ask-status'].map(
        (id) => within(page).queryByTestId(id)?.textContent,
      );
      return [...checked, ...said].filter((text) => text !== undefined);
    });

it.each([
  ['choices as plain text', [{ question: 'Format?', options: 'MP4, GIF' }]],
  ['a choice that is no object', [{ question: 'Format?', options: [null, 'MP4'], header: 1 }]],
])('a refused question with %s is drawn without them', (_what, questions) => {
  render(inScope({}, call('InputValidationError', { questions })));
  expect(screen.getByTestId('chat-ask-question-text')).toHaveTextContent('Format?');
  expect(screen.queryByTestId('chat-ask-option')).toBeNull();
});

const REPLY = 'The user answered: "Format?"="MP4", "Tags?"="b, a, matte". Read the answers carefully.';
const ENVIRONMENT = { question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] };
const twins = [
  { id: 'deploy', ...ENVIRONMENT },
  { id: 'test', ...ENVIRONMENT },
];

it.each<[string, ToolPart, string[][]]>([
  [
    'the saved answers before the reply, a typed one whole',
    call({
      content: REPLY,
      askUserQuestion: [
        { question: 'Format?', answer: ['GIF'], choices: ['GIF'], notes: 'loop it' },
        { question: 'Tags?', answer: ['b', 'a, matte'], choices: ['b'], other: 'a, matte' },
      ],
    }),
    [
      ['GIF', 'Note: “loop it”'],
      ['b', 'Written by you: a, matte'],
    ],
  ],
  [
    'labels alone, where any the agent never offered is typed',
    call({
      content: REPLY,
      askUserQuestion: [
        { question: 'Format?', answer: ['GIF', 'ProRes'] },
        { question: 'Tags?', answer: ['b', 'a, matte'] },
      ],
    }),
    [
      ['GIF', 'Written by you: ProRes'],
      ['b', 'Written by you: a, matte'],
    ],
  ],
  [
    'the CLI’s answer map before its input’s, the daemon’s parse and the reply',
    call(
      {
        content: REPLY,
        askUserQuestion: [{ question: 'Format?', answer: ['MP4'] }],
        answers: { 'Format?': 'MP4, 4K' },
      },
      { answers: { 'Format?': 'GIF' } },
    ),
    [['Written by you: MP4, 4K'], ['Not answered']],
  ],
  ['the reply text', call({ content: REPLY, askUserQuestion: [] }), [['MP4'], ['a', 'b', 'Written by you: matte']]],
  [
    'the only answer on its own question',
    call({ content: '', askUserQuestion: [{ question: 'Tags?', answer: ['b'] }] }),
    [['Not answered'], ['b']],
  ],
  [
    'a reworded question’s answer on the one in its place',
    call({
      content: '',
      askUserQuestion: [
        { question: 'Which format?', answer: ['GIF'] },
        { question: 'Tags?', answer: ['b'] },
      ],
    }),
    [['GIF'], ['b']],
  ],
  [
    'saved answers by id where two questions share their text',
    call(
      {
        content: '',
        askUserQuestion: [
          { question: 'Which environment?', questionId: 'test', answer: ['Staging'], choices: ['Staging'] },
          { question: 'Which environment?', questionId: 'deploy', answer: ['Prod'], choices: ['Prod'] },
        ],
      },
      { questions: twins },
    ),
    [['Prod'], ['Staging']],
  ],
  [
    'an answer map by id where two questions share their text',
    call({ content: '', answers: { test: 'Staging' } }, { questions: twins }),
    [['Not answered'], ['Staging']],
  ],
])('draws %s', (_source, part, answers) => {
  render(<QuestionCard part={part} />);
  expect(drawn()).toEqual(answers);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName(/^Answered: /);
});

const ANSWERS = {
  answers: { 'Format?': 'ProRes' },
  askUserQuestion: [{ question: 'Format?', answer: ['ProRes'], choices: [], other: 'ProRes' }],
};
it.each<[string, ToolPart, Partial<TranscriptScope>, string]>([
  ['in a running turn', call(undefined), { live: true }, 'Waiting for your answer'],
  ['in a turn that ended without a result', call(undefined), { live: false }, 'Not answered'],
  ['in a turn that was cancelled', call(undefined), { live: false, cancelled: true }, 'Stopped, not answered'],
  ['the viewer skipped', call('User skipped the question'), {}, 'Skipped'],
  ['the viewer refused', { ...call('The user declined to answer.'), isError: true } as ToolPart, {}, 'Not answered'],
  ['with an opaque result', call({ content: 'Done.' }), {}, 'Answer not recorded'],
  ['with a reply to another question', call('The user answered: "Unknown?"="Done.".'), {}, 'Answer not recorded'],
  ['that was interrupted', { ...call(REPLY), isError: true } as ToolPart, {}, 'Interrupted, not answered'],
  [
    'whose reply the CLI made up',
    call({ content: '{"questionReplyOrigin":"synthetic"}', ...ANSWERS }),
    {},
    'Interrupted, not answered',
  ],
  [
    'whose reply nothing vouches for',
    call({ content: '{"questionReplyOrigin":"unverified"}', ...ANSWERS }),
    {},
    'Answer not recorded',
  ],
])('says how a question stands %s, without its raw reply', (_when, part, scope, status) => {
  render(inScope(scope, part));
  expect(drawn()).toEqual([[status], [status]]);
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName(`${status}: Format? · Tags?`);
  expect(screen.queryByText(/Done|Unknown|ProRes|declined|skipped the|questionReplyOrigin/)).toBeNull();
});

it('keeps an earlier answer on its own call when a later identical question is interrupted', () => {
  const answered = call({ content: REPLY, ...ANSWERS });
  const interrupted = { ...call({ content: '{"questionReplyOrigin":"synthetic"}' }), toolCallId: 'later' };
  render(inScope({ live: false }, answered, interrupted));
  expect(screen.getAllByTestId('chat-ask-card').map((card) => [card.dataset.activityId, drawn(card)])).toEqual([
    ['q', [['Written by you: ProRes'], ['Not answered']]],
    ['later', [['Interrupted, not answered'], ['Interrupted, not answered']]],
  ]);
});

it('freezes the questionnaire: every option shown, the chosen ones checked, nothing to focus or press', () => {
  const before = document.activeElement;
  const askUserQuestion = [{ question: 'Tags?', answer: ['a', 'c'], choices: ['a', 'c'] }];
  render(<QuestionCard part={call({ content: '', askUserQuestion }, { questions: [TAGS] })} />);
  expect(document.activeElement).toBe(before);
  const card = screen.getByTestId('chat-ask-card');
  expect(card.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')).toHaveLength(0);
  const boxes = screen.getAllByRole<HTMLInputElement>('checkbox');
  expect(boxes.map((box) => [box.value, box.checked, box.disabled])).toEqual([
    ['a', true, true],
    ['b', false, true],
    ['c', true, true],
  ]);
  expect(screen.getAllByTestId('chat-ask-option')).toHaveLength(1);
  expect(screen.getByText('b')).toHaveClass('text-muted-foreground');
  expect(screen.getByText('a')).toHaveClass('text-foreground');
});

const back = () => screen.getByRole('button', { name: 'Back to the previous question' });
const next = () => screen.getByRole('button', { name: 'Next question' });

it.each([
  ['Back and Next', () => fireEvent.click(back()), () => fireEvent.click(next())],
  [
    'the arrow keys',
    () => fireEvent.keyDown(next(), { key: 'ArrowLeft' }),
    () => fireEvent.keyDown(next(), { key: 'ArrowRight' }),
  ],
])('pages several questions one at a time with %s, the rest out of reach', (_how, goBack, goNext) => {
  // Format answered, Tags left out, Ship answered.
  const askUserQuestion = [
    { question: 'Format?', answer: ['GIF'], choices: ['GIF'] },
    { question: 'Ship?', answer: ['No'], choices: ['No'] },
  ];
  render(<QuestionCard part={call({ content: '', askUserQuestion }, { questions: [FORMAT, TAGS, SHIP] })} />);
  const card = screen.getByTestId('chat-ask-card');
  expect(card).toHaveAccessibleName('Answered: Format? · Tags? · Ship?');
  expect([...card.querySelectorAll('button, a[href], input:enabled, [tabindex]:not([tabindex="-1"])')]).toEqual([
    back(),
    next(),
  ]);
  const at = (header: string | undefined, title: string, page: number) => {
    const pages = screen.getAllByTestId('chat-ask-question');
    expect(pages.map((other) => other.hidden)).toEqual([1, 2, 3].map((number) => number !== page));
    expect(pages.map((other) => other.hasAttribute('inert'))).toEqual([1, 2, 3].map((number) => number !== page));
    expect(within(pages[page - 1]!).queryByTestId('chat-ask-header')?.textContent).toBe(header);
    expect(screen.getByText(title)).toBeVisible();
    expect(screen.getByTestId('chat-ask-progress').textContent).toBe(`Question ${page} of 3`);
    expect([back(), next()].map((button) => button.getAttribute('aria-disabled'))).toEqual([
      page === 1 ? 'true' : null,
      page === 3 ? 'true' : null,
    ]);
  };
  next().focus();
  at('Export · answered', 'Format?', 1);
  expect(screen.getByRole('radio', { name: 'GIF' })).toBeChecked();
  goNext();
  at(undefined, 'Tags?', 2);
  goNext();
  goNext();
  at('Answered', 'Ship?', 3);
  // The end button is not disabled, so focus keeps its place.
  expect(next()).toHaveFocus();
  goBack();
  goBack();
  goBack();
  at('Export · answered', 'Format?', 1);
});

it('leaves a pending question to the gate and records the result when it closes', () => {
  const { rerender } = render(inScope({ live: false, pendingToolIds: new Set(['q']) }, call(undefined)));
  expect(screen.queryByTestId('chat-ask-card')).toBeNull();
  rerender(inScope({ live: false }, call('User skipped the question')));
  expect(screen.getByTestId('chat-ask-card')).toHaveTextContent('Skipped');
});
