// @vitest-environment jsdom
/** The one-line row: title, then exactly one trailing value. */
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { SessionCustom } from '../view-model/chat-to-thread-custom';
import { useReadMarks, markRead, unseenFailure } from '../read-marks';
import { SessionActivity } from '../SessionActivity';
import { clearMove, showMove, type Move } from '../../session-moves/moves';
import { RowBody } from '../SessionRowBody';
import { rowItem } from './session-rows-fixture';

interface Row {
  custom?: Partial<SessionCustom>;
  unread?: boolean;
  offline?: boolean;
  projectName?: string;
  status?: string;
  value?: string;
  /** What assistive tech hears between the title and the trailing value. */
  says: string;
}

const working = { displayStatus: 'working' } as const;

it.each<[string, Row]>([
  ['idle, with the time', { says: 'mainframe-ui' }],
  [
    'a question from an unopened session',
    {
      custom: { hasPending: true, waitingReason: 'question', waitingText: 'Which branch?' },
      status: 'needs-you',
      value: 'Question',
      says: 'mainframe-ui',
    },
  ],
  ['running', { custom: working, status: 'running', value: 'Running', says: 'mainframe-ui' }],
  [
    'waiting, which outranks a running turn',
    { custom: { ...working, delegatedWaiting: true }, status: 'needs-you', value: 'Needs you', says: 'mainframe-ui' },
  ],
  [
    'waiting on a permission, which outranks unread',
    {
      custom: { hasPending: true },
      unread: true,
      status: 'needs-you',
      value: 'Needs you',
      says: 'mainframe-ui, unread',
    },
  ],
  [
    'of an offline worker, whatever it last did',
    { custom: { hasPending: true }, offline: true, status: 'offline', value: '31m, offline', says: 'mainframe-ui' },
  ],
  ['without a project, whatever name it was handed', { custom: { noProject: true }, says: 'No project' }],
  ['of a project not known yet', { projectName: undefined, says: 'No project' }],
  ['pinned', { custom: { pinned: true }, says: 'mainframe-ui, pinned' }],
  [
    'unread, with its folder and transcript gone',
    {
      custom: { worktreeMissing: true, transcriptMissing: true },
      unread: true,
      status: 'unread',
      value: 'Unread',
      says: 'mainframe-ui, unread, worktree missing, transcript missing',
    },
  ],
])(
  'draws a row %s',
  (_row, { custom, unread = false, offline = false, status = 'idle', value = '31m', says, ...row }) => {
    const item = rowItem('chat-1', { updatedAt: Date.now() - 31 * 60_000, ...custom });
    const projectName = 'projectName' in row ? row.projectName : 'mainframe-ui';
    render(
      <button type="button">
        <RowBody
          item={item}
          title="Fix the login race"
          unread={unread}
          offline={offline}
          projectName={projectName}
          renameSlot={null}
          actionsSlot={null}
        />
      </button>,
    );
    expect(screen.getByTestId('sessions-row-title').dataset.unread).toBe(unread ? 'true' : undefined);
    const trailing = screen.getByTestId('sessions-row-status');
    expect(trailing).toHaveAttribute('data-status', status);
    expect(trailing.textContent).toBe(value);
    expect(screen.getByRole('button').textContent).toBe(`Fix the login race, ${says},${value}`);
  },
);

it.each<[string, Partial<SessionCustom>, boolean, boolean]>([
  ['runs', working, false, true],
  ['ran on a computer that is offline now', working, true, false],
  ['waits', { ...working, hasPending: true }, false, false],
  ['is idle', {}, false, false],
])('shimmers the title of a session only while it runs: it %s', (_, custom, offline, shimmers) => {
  const row = { title: 'Fix', unread: false, offline, renameSlot: null, actionsSlot: null };
  render(<RowBody item={rowItem('chat-1', custom)} {...row} />);
  expect(screen.getByTestId('sessions-row-title').classList.contains('shimmer')).toBe(shimmers);
});

it('shows the last answer after restarting without a live chat controller', () => {
  const item = rowItem('unopened', { lastAnswer: 'The tests passed.' });
  render(<SessionActivity custom={item.custom} unread={false} />);
  expect(screen.getByText('The tests passed.')).toBeVisible();
});

it('says what came out in place of the start of the answer', () => {
  const item = rowItem('told', { lastAnswer: 'I looked at the bundle first.', outcome: 'Now 286 kB.' });
  render(<SessionActivity custom={item.custom} unread />);
  expect(screen.getByText('Now 286 kB.')).toBeVisible();
  expect(screen.queryByText('I looked at the bundle first.')).toBeNull();
});

it('says why a session failed and since when, instead of its last answer', () => {
  const failedAt = new Date(Date.now() - 5 * 60_000).toISOString();
  const item = rowItem('failed', { failedAt, failureReason: 'The usage limit was reached.', lastAnswer: 'Earlier' });
  render(<SessionActivity custom={item.custom} unread />);
  expect(screen.getByText('Failed')).toBeVisible();
  expect(screen.getByText('5 min ago')).toBeVisible();
  expect(screen.getByText('The usage limit was reached.')).toBeVisible();
  expect(screen.queryByText('Earlier')).toBeNull();
});

it('marks only the viewed failure as read, even when two workers use the same session ID', async () => {
  const at = (failedAt: string) => rowItem('other', { displayStatus: 'idle', failedAt, unreadAt: failedAt });
  const failed = at('2026-12-01T10:00:00Z');
  const isNew = (item = failed, worker?: string) => unseenFailure(useReadMarks.getState(), item, worker);
  expect(isNew()).toBe(true);
  markRead('local', new Map([['other', '2026-12-01T10:00:00Z']]));
  await useReadMarks.persist.rehydrate();
  expect(isNew()).toBe(false);
  expect(isNew(failed, 'another-worker')).toBe(true);
  expect(isNew(at('2026-12-01T10:01:00Z'))).toBe(true);
});

it.each<[string, Move['state'], string, string]>([
  ['on its way', { kind: 'moving', phase: 'stage' }, 'idle', 'Moving'],
  [
    'whose move stopped',
    { kind: 'failed', problem: { title: 'Offline', detail: '' }, again: { projectId: 'p9' } },
    'needs-you',
    'Needs you',
  ],
])('marks a chat %s', (_, state, status, value) => {
  showMove({ moveId: 'm1', sourceId: 'local', chatId: 'chat-1', to: 'Studio', state });
  const row = { title: 'Fix', unread: false, offline: false, renameSlot: null, actionsSlot: null };
  render(<RowBody item={rowItem('chat-1', {})} {...row} />);
  clearMove('m1');
  const trailing = screen.getByTestId('sessions-row-status');
  expect(trailing).toHaveAttribute('data-status', status);
  expect(trailing).toHaveTextContent(value);
});

it.each([
  ['goes on by itself', { resetsAt: Date.now() + 3_600_000, waitsForYou: false }, /^Continues \d/, 'continues at'],
  ['waits for the person', { resetsAt: Date.now() + 3_600_000, waitsForYou: true }, /^Limit$/, 'resets at'],
  ['has no known reset', { waitsForYou: false }, /^Limit$/, 'Limit reached'],
])('says when a chat at its limit continues: it %s', (_, stop, value, card) => {
  const item = rowItem('chat-1', { stoppedBy: { by: 'limit', ...stop }, failedAt: '2026-12-01T10:00:00Z' });
  const row = { title: 'Fix', unread: true, failed: true, offline: false, renameSlot: null, actionsSlot: null };
  render(<RowBody item={item} {...row} />);
  expect(screen.getByTestId('sessions-row-status').textContent).toMatch(value);
  const { container } = render(<SessionActivity custom={item.custom} unread />);
  expect(container).toHaveTextContent(card);
});
