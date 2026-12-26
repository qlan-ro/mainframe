/** Another agent's transcript inside its row: nothing it holds may be lost (T1c, T1f). */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, prompt, running, stamp, stamps, system, text, tool, user } from './fixtures';
import { AgentSteps, type AgentStepsProps } from '../AgentSteps';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

// The task's own chat has no daemon here; its row and its Result are the real ones.
vi.mock('../../../orchestration/TaskChatSteps', async () => {
  const { AgentSteps: Steps } = await import('../AgentSteps');
  return {
    RunningTaskPreview: () => null,
    TaskChatSteps: ({ chatId, ...props }: AgentStepsProps & { chatId: string }) => (
      <Steps {...props} chatId={chatId} messages={[]} />
    ),
  };
});

let roots = 0;
// What an agent's transcript holds: its finished turns stay open (`nested-turns.test.tsx` covers their records).
beforeEach(() => useUiPrefs.setState({ finishedWork: 'open' }));

function show(messages: readonly ThreadMessage[], props: Partial<AgentStepsProps> = {}) {
  const rootId = `steps-${++roots}`;
  const steps = (next: readonly ThreadMessage[], more: Partial<AgentStepsProps>) => (
    <TurnFixture rootId={rootId} messages={[user('Go'), assistant([text('Host')], 'host')]}>
      <div data-testid="agent">
        <AgentSteps messages={next} messageId="host" toolCallId="agent" outcome="done" {...more} />
      </div>
    </TurnFixture>
  );
  const view = render(steps(messages, props));
  return { update: (next: readonly ThreadMessage[], more = props) => view.rerender(steps(next, more)) };
}
const agent = () => within(screen.getByTestId('agent'));
const brought = () => agent().queryByTestId('chat-agent-result')?.textContent;
const image = (data: string) => ({ type: 'image', image: `data:image/png;base64,${data}` }) as const;
const PROMPT = 'Review the diff';
const asked = user(PROMPT, 'p');
/** Stamps of the agent's own steps, as the daemon reads them over its transcript (todo #467). */
const own = (...roles: Parameters<typeof stamps>[1]) => ({ stamps: stamps('p', roles) });

describe('what its transcript holds', () => {
  it('shows the prompt once, its steps and its answer, under its row’s own path menu', () => {
    show([asked, assistant([bash('b', 'git diff'), text('Looks right.')], 'a', own('work', 'answer'))], {
      prompt: PROMPT,
    });
    expect(agent().getAllByText(/Review the diff/)).toHaveLength(1);
    expect(agent().getByTestId('chat-agent-prompt')).toHaveTextContent(PROMPT);
    expect(agent().getByTestId('chat-row-b')).toBeVisible();
    expect(brought()).toBe('ResultLooks right.');
    expect(agent().getAllByText('Looks right.')).toHaveLength(1);
    expect(agent().queryByTestId('chat-message-menu-trigger')).toBeNull();
    expect(screen.getAllByTestId('chat-message-menu-trigger')).toHaveLength(1);
  });

  it('shows pictures, system messages, follow-ups, reviews and the error it ended on', () => {
    const pictured = { ...asked, content: [...asked.content, image('PROMPT')] };
    const said = { ...system('s2', {}), content: [text('Switched to plan mode')] } as ThreadMessage;
    const followUp = {
      ...user('And this one', 'f'),
      content: [text('And this one'), image('FOLLOWUP')],
      attachments: [{ id: 'att', type: 'document', name: 'notes.txt', status: { type: 'complete' }, content: [] }],
    } as unknown as ThreadMessage;
    const review = user('', 'r', {
      reviewComment: { file: 'src/a.ts', comments: [{ start: 3, end: 3, code: 'x', body: 'Rename it' }] },
    });
    show(
      [
        pictured,
        system('s1', { isCompacted: true }),
        said,
        followUp,
        review,
        assistant([bash('b', 'plot'), text('Here it is.'), image('ANSWER')], 'a'),
        assistant([text('Boom')], 'e', { custom: { errorText: 'Provider disconnected' } }),
      ],
      { prompt: PROMPT, outcome: 'failed' },
    );
    fireEvent.click(agent().getAllByTestId(/^chat-image-a-\d+-toggle$/)[0]!);
    const pictures = [...screen.getByTestId('agent').querySelectorAll('img')].map((img) => img.src.split(',')[1]);
    expect(pictures).toEqual(['PROMPT', 'FOLLOWUP', 'ANSWER']);
    expect(agent().getByTestId('chat-compaction-pill')).toBeVisible();
    expect(agent().getByText('Switched to plan mode')).toBeVisible();
    expect(agent().getByText('And this one')).toBeVisible();
    expect(agent().getByTestId('chat-user-attachment-notes.txt')).toBeVisible();
    expect(agent().getByTestId('chat-user-review-comment')).toHaveTextContent('Rename it');
    expect(agent().getByTestId('chat-error-block')).toHaveTextContent('Provider disconnected');
  });

  it('folds the task request without repeating the parent session', () => {
    const wrapped = `<mainframe-agent-message from="parent" kind="task">\n${PROMPT}\n</mainframe-agent-message>`;
    show([user(wrapped, 'p'), assistant([text('Ok.')], 'a')], { prompt: PROMPT });
    expect(agent().getAllByText(/Review the diff/)).toHaveLength(1);
    const taskPrompt = within(agent().getByTestId('chat-agent-prompt'));
    expect(taskPrompt.getByText('Asked: ' + PROMPT)).toBeVisible();
    expect(taskPrompt.queryByTestId('chat-agent-message-attribution')).toBeNull();
    expect(screen.getByTestId('agent')).not.toHaveTextContent('mainframe-agent-message');
  });

  const result = (task: string) =>
    `<mainframe-task-result task="${task}" chat="kid" status="completed">\nNo races.\n</mainframe-task-result>`;
  it.each([
    ['t2', 'after its prompt', [asked], PROMPT],
    ['t3', 'in a window without one', [], undefined],
  ])('shows the delivered task result %s as a line, never its markup, %s', (task, _where, before, promptText) => {
    show([...before, user(result(task), 'r'), assistant([text('Ok.')], 'a')], { prompt: promptText });
    expect(screen.getByTestId('agent')).not.toHaveTextContent('mainframe-task-result');
    fireEvent.click(agent().getByTestId(`chat-task-result-${task}`));
    expect(agent().getByText('No races.')).toBeVisible();
  });

  it('shows a result in the row of the task it belongs to, and nowhere else', async () => {
    const task = tool({
      toolCallId: 'kid',
      toolName: 'mcp__mainframe__delegate_task',
      args: { task: 'Race review' },
      result: JSON.stringify({ taskId: 't1', childChatId: 'kid-chat', status: 'running' }),
    });
    const delivered = prompt(result('t1'), 'r', { turn: 'p', part: 1, absorbedBy: ['kid'] });
    show([asked, assistant([task], 'a'), delivered, assistant([text('Ok.')], 'a2')], { prompt: PROMPT });
    expect(agent().queryByTestId('chat-task-result-t1')).toBeNull();
    expect(agent().getByText('No races.')).toBeVisible();
    fireEvent.click(agent().getByTestId('chat-tool-delegate-task-card-toggle'));
    expect(await agent().findByText('No races.')).toBeVisible();
  });

  it('shows a skill’s text in its marker, once', () => {
    const skill = { skillName: 'design', path: '/s/SKILL.md', content: '# Design' };
    const call = tool({ toolCallId: 'sk', toolName: 'Skill', args: { skill: 'design' }, result: 'ok' });
    const loaded = system('s', { skillLoaded: skill, turn: stamp('p', 'marker', { absorbedBy: ['sk'] }) });
    show([asked, assistant([call], 'a'), loaded], { prompt: PROMPT });
    expect(agent().queryByTestId('chat-skill-loaded-pill')).toBeNull();
    fireEvent.click(agent().getByTestId('chat-marker-skill-toggle'));
    expect(agent().getByTestId('chat-skill-content')).toHaveTextContent('# Design');
  });
});

describe('what it brought back', () => {
  it.each<[string, Partial<AgentStepsProps>]>([
    ['it works', { outcome: 'going' }],
    ['nothing says it ended', { outcome: 'unknown' }],
    ['the window’s newest pages were dropped', { endsEarly: true }],
  ])('claims no answer while %s: its words are steps', (_why, props) => {
    const messages = [asked, assistant([bash('b', 'ls'), text('Halfway there.')], 'a', own('work', 'answer'))];
    show(messages, { prompt: PROMPT, ...props });
    expect(brought()).toBeUndefined();
    expect(agent().getByTestId('chat-step-text')).toHaveTextContent('Halfway there.');
  });

  it.each([
    ['On it.', 'No races.'],
    ['Not Done yet.', 'Done'],
  ])('keeps its earlier result while it works again: it says “%s”, “%s” came back before', (said, result) => {
    // A bounded window: its first message is not the prompt.
    show([user('More', 'late'), assistant([text(said)], 'a')], { prompt: PROMPT, outcome: 'going', result });
    expect(agent().getByTestId('chat-agent-prompt')).toHaveTextContent(PROMPT);
    expect(agent().getByText('More')).toBeVisible();
    expect(brought()).toBe(`Earlier result${result}`);
  });

  it.each([
    ['failed', 'Halfway there.', 'Out of budget', 'Error'],
    ['stopped', 'Halfway there.', 'Out of budget', 'Result'],
    ['done', 'See above.', 'Two races found.', 'Result'],
    ['done', 'Done', 'Not Done: 3 tests FAILED', 'Result'],
    ['done', 'Not Done: 3 tests FAILED', 'Done', 'Result'],
    ['done', 'Done: see the log', 'Done', 'Result'],
  ] as const)('keeps both, when it is %s: it last said “%s”, and “%s” came back', (outcome, said, result, label) => {
    show([asked, assistant([bash('b', 'ls'), text(said)], 'a', own('work', 'answer'))], {
      prompt: PROMPT,
      outcome,
      result,
    });
    expect(agent().getByTestId('chat-step-text')).toHaveTextContent(said);
    expect(brought()).toBe(`${label}${result}`);
  });

  it('repeats its last words once when they begin, or are, what came back', () => {
    const cut = { prompt: PROMPT, result: 'All good. Also: 3 tests FAILED' };
    const messages = [asked, assistant([text('All good.')], 'a', own('answer'))];
    const { update } = show(messages, cut);
    const said = () => screen.getByTestId('agent').textContent!.match(/All good\./g);
    expect(said()).toHaveLength(1);
    expect(brought()).toBe(`Result${cut.result}`);
    // What the daemon cut short is offered whole.
    update(messages, { ...cut, resultBody: <button>Show full output</button> });
    expect(agent().getByRole('button', { name: 'Show full output' })).toBeVisible();
    const answer = assistant([text('First.'), text('All good.')], 'a', own('answer', 'answer'));
    update([asked, answer], { prompt: PROMPT, result: 'All good.' });
    expect(said()).toHaveLength(1);
    expect(brought()).toContain('First.');
  });

  it.each([
    ['Looks right.', false],
    ['Two races found.', true],
    ['Looks right. And more', true],
    ['', true],
  ])('draws its steps bare where “%s” is shown around them; its last words are among them: %s', (result, kept) => {
    show([asked, assistant([bash('b', 'git diff'), text('Looks right.')], 'a', own('work', 'answer'))], {
      bare: true,
      prompt: PROMPT,
      result,
    });
    expect(agent().queryByText(PROMPT)).toBeNull();
    expect(agent().getByTestId('chat-row-b')).toBeVisible();
    expect(brought()).toBeUndefined();
    expect(agent().queryAllByText('Looks right.')).toHaveLength(kept ? 1 : 0);
    expect(agent().queryByText('Two races found.')).toBeNull();
  });

  // A Codex card reopened with no prompt between its rounds keeps the parent turn's id on both; the daemon's
  // `round` tells them apart (todo #467). The converter keeps first-seen order, so a late round-0 step can be last.
  const round = (index: number, id: string, ...content: Parameters<typeof assistant>[0]) =>
    assistant(content, id, {
      stamps: stamps('p', content.length > 1 ? ['work', 'answer'] : ['work'], { round: index }),
    });
  const second = round(1, 'r1', bash('b2', 'make lint'), text('Second answer.'));
  it.each([
    ['in order', [round(0, 'r0', bash('b1', 'make'), text('First answer.')), second], ['First answer.']],
    ['with an earlier round’s late step last', [second, round(0, 'r0', bash('b1', 'make'))], []],
  ])('takes its answer from its latest round alone, %s', (_how, rounds, steps) => {
    show([asked, ...rounds], { prompt: PROMPT });
    expect(brought()).toBe('ResultSecond answer.');
    expect(
      agent()
        .queryAllByTestId('chat-step-text')
        .map((step) => step.textContent),
    ).toEqual(steps);
  });
});

describe('its steps', () => {
  it('folds its calls, with the one in progress, and says they are done once it is', () => {
    const calls = (more = {}) => [asked, assistant([bash('b1', 'pnpm build'), bash('b2', 'pnpm test', more)], 'a')];
    const { update } = show(calls(running), { prompt: PROMPT, outcome: 'going' });
    expect(agent().getByRole('button', { name: 'Running pnpm test' })).toHaveAttribute('aria-expanded', 'false');
    expect(agent().queryByTestId('chat-row-b2')).toBeNull();
    update(calls(), { prompt: PROMPT });
    expect(agent().getByRole('button', { name: 'Done: Ran 2 commands' })).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    ['going', 'running', undefined],
    ['stopped', 'stopped', 'stopped'],
    ['done', null, 'no result'],
    ['failed', null, 'no result'],
    ['unknown', null, 'no result'],
  ] as const)('reads a step with no outcome of an agent that is %s as %s: %s', (outcome, status, receipt) => {
    show([asked, assistant([bash('b', 'sleep 60', running)], 'a')], { prompt: PROMPT, outcome });
    const row = agent().getByTestId('chat-row-b');
    expect(row.querySelector('[data-slot=trace-line]')!.getAttribute('data-status')).toBe(status);
    expect(agent().queryByTestId('chat-row-b-receipt')?.textContent).toBe(receipt);
    expect(row.querySelector('.animate-spin, [data-slot=spinner]')).toBeNull();
  });

  const newer = [assistant([bash('b2', 'git status')], 'a2'), assistant([bash('b3', 'git diff')], 'a3')];
  const older = [assistant([bash('b0', 'ls')], 'a0'), assistant([bash('b1', 'pwd')], 'a1')];

  // The list keys rows by message id (assistant-ui 0.15.38), so the browser and the scroll owner can anchor on them.
  it('keeps the element of every row when an older page lands above', () => {
    const { update } = show(newer, { bare: true });
    const rows = () => ['b2', 'b3'].map((id) => agent().getByTestId(`chat-row-${id}`));
    const before = rows();
    update([...older, ...newer]);
    expect(agent().getByTestId('chat-row-b0')).toBeVisible();
    expect(rows().map((row, index) => row === before[index])).toEqual([true, true]);
  });

  it('previews its last steps without the messages that precede them', () => {
    const note = { ...system('old', {}), content: [text('Old system note')] } as ThreadMessage;
    show([user('Old instruction', 'old-user'), note, ...older, ...newer], {
      bare: true,
      outcome: 'going',
      previewSteps: 3,
    });
    expect(agent().getByTestId('chat-row-b1')).toBeVisible();
    expect(agent().queryByTestId('chat-row-b0')).toBeNull();
    expect(agent().queryByText(/^Old /)).toBeNull();
  });
});
