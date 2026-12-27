/** A turn's events once its work folds: which stay out, which share a pill, and how a jump reaches one inside it. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { jumpToActivitySource } from '@/features/session-panel/activity-source';
import { assistant, failed, prompt, stamps, text, tool } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  Element.prototype.scrollIntoView = vi.fn();
});

const event = (toolCallId: string, toolName: string, args: object, result = 'ok') =>
  tool({ toolCallId, toolName, args: args as never, result });
const turn = (calls: ReturnType<typeof tool>[], ends?: Parameters<typeof stamps>[2]): ThreadMessage[] => [
  prompt('Set up the follow-ups', 'u1'),
  assistant([...calls, text('All set.')], 'a1', {
    stamps: stamps('u1', [...calls.map(() => 'work' as const), 'answer'], ends),
  }),
];
const three = [
  event('cron', 'CronCreate', { cron: '0 9 * * 1-5', prompt: 'Post the review status' }),
  event('wake', 'ScheduleWakeup', { delaySeconds: 60, prompt: 'Check the build' }),
  event('note', 'PushNotification', { message: 'Quota fix ready' }),
];

it('lists three events in one pill, each opening on its own', () => {
  show(turn(three));
  const pill = screen.getByTestId('chat-events-cron');
  expect(pill).toHaveTextContent('Set 2 schedules, notified you');
  expect(screen.queryByText('Post the review status')).toBeNull();
  fireEvent.click(pill);
  const list = within(screen.getByTestId('chat-events-cron-body'));
  expect(list.getAllByRole('button').map((row) => row.textContent)).toEqual([
    expect.stringContaining('Scheduled Post the review status'),
    expect.stringContaining('Scheduled a wakeup'),
    expect.stringContaining('Notified you: Quota fix ready'),
  ]);
});

const apart = [
  three[0]!,
  tool({ toolCallId: 'read-1', args: { file_path: '/src/a.ts' } }),
  three[1]!,
  text('Now the notice.'),
  three[2]!,
];
it.each([
  ['joins events with only folded-away steps between them', 'fold', ['chat-events-cron']],
  ['keeps them apart while those steps show', 'open', []],
] as const)('%s', (_name, finishedWork, pills) => {
  useUiPrefs.setState({ finishedWork });
  show([
    prompt('Set up the follow-ups', 'u1'),
    assistant([...apart, text('All set.')], 'a1', {
      stamps: stamps('u1', ['marker', 'work', 'marker', 'work', 'marker', 'answer']),
    }),
  ]);
  expect(screen.queryAllByTestId(/^chat-events-[^-]+$/).map((pill) => pill.dataset.testid)).toEqual(pills);
});

it('keeps events apart around a failed one, which stays in sight', () => {
  const calls = [
    three[0]!,
    three[1]!,
    tool({ toolCallId: 'skill', toolName: 'Skill', args: { skill: 'review' }, ...failed }),
    three[2]!,
  ];
  show([
    prompt('Set up the follow-ups', 'u1'),
    assistant([...calls, text('All set.')], 'a1', {
      stamps: stamps('u1', [...calls.map(() => 'marker' as const), 'answer']),
    }),
  ]);
  expect(screen.queryAllByTestId(/^chat-events-/)).toEqual([]);
});

it('opens the closed pill for a jump to one of its events', async () => {
  show(turn(three));
  await act(async () => void jumpToActivitySource('chat-fixture', { toolCallId: 'wake', messageId: 'a1' }));
  await waitFor(() => expect(document.querySelector('[data-activity-id="wake"]')).toBeVisible());
});

it('keeps a monitor that failed after it started out of the folded work, and says so', () => {
  const watch = event('watch', 'Monitor', { command: 'pnpm dev', description: 'the dev server' }, 'Monitor started');
  show([
    ...turn([watch]),
    prompt('The monitor stopped', 'h1', { turn: 'h1', completes: [{ call: 'watch', status: 'failed' }] }),
    assistant([text('It crashed.')], 'a2', { stamps: stamps('h1', ['answer']) }),
  ]);
  const pill = screen.getByTestId('chat-marker-monitor');
  expect(pill).toBeVisible();
  expect(pill).toHaveTextContent(/the dev server.*failed/);
});
