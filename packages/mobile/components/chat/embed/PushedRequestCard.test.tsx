import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';

const worker = vi.hoisted(() => ({ pending: vi.fn(), send: vi.fn() }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-notifications', () => ({}));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../../lib/api', () => ({ getPendingRequest: worker.pending }));
vi.mock('../../../lib/open-push', () => ({ sentBy: () => ({ id: 'studio' }) }));
vi.mock('../../../lib/worker-client', () => ({
  workerClient: async () => ({ http: { apiBase: () => '', requestEmpty: worker.send } }),
}));

import { rememberNotice } from '../../../lib/pushed-request';
import { PushedRequestCard } from './PushedRequestCard';

const command = 'pnpm test --filter checkout';
const notice = {
  title: 'Fix the flaky checkout test',
  body: `Wants to run: ${command}`,
  categoryIdentifier: 'mfCommand',
  data: { type: 'permission', workerId: 'w', chatId: 'c', requestId: 'r', kind: 'command', command },
};
const bash = { requestId: 'r', toolName: 'Bash', input: { command, description: 'Run the checkout tests' } };

const open = (content: typeof notice = notice, loaded = false, pending = false) => {
  rememberNotice(content);
  return render(<PushedRequestCard chatId="c" loaded={loaded} pending={pending} />);
};

beforeEach(() => {
  worker.pending.mockReset().mockResolvedValue(bash);
  worker.send.mockReset().mockResolvedValue(undefined);
});

it('answers the request before the session is there', async () => {
  const { rerender } = open();
  expect(screen.getByText('Getting the session')).toBeVisible();
  expect(screen.getByText(command)).toBeVisible();
  expect(await screen.findByText('Run the checkout tests')).toBeVisible();
  fireEvent.click(screen.getByText('Allow once'));
  expect(await screen.findByText('Allowed once')).toBeVisible();
  expect(worker.send.mock.calls[0]?.[2]).toMatchObject({ requestId: 'r', action: 'allow-once', command });
  rerender(<PushedRequestCard chatId="c" loaded pending={false} />);
  expect(screen.queryByText('Allowed once')).toBeNull();
});

it('leaves the request to the session once that shows it', async () => {
  const { rerender } = open();
  await screen.findByText('Run the checkout tests');
  rerender(<PushedRequestCard chatId="c" loaded pending />);
  expect(screen.queryByText(command)).toBeNull();
});

it.each([
  ['before it was opened', () => worker.pending.mockResolvedValue(null)],
  ['while it was read', () => worker.send.mockRejectedValue(new ApiRequestError('Answered', [], 409))],
])('says that a request answered %s no longer waits, and can be closed', async (_, answered) => {
  answered();
  const { rerender } = open();
  await act(async () => {});
  const allow = screen.queryByText('Allow once');
  if (allow) fireEvent.click(allow);
  expect(await screen.findByText('This no longer waits for an answer')).toBeVisible();
  expect(screen.queryByText('Allow once')).toBeNull();
  rerender(<PushedRequestCard chatId="c" loaded pending={false} />);
  fireEvent.click(screen.getByText('Close'));
  expect(screen.queryByText('This no longer waits for an answer')).toBeNull();
});

it('takes no answer when the worker asks for something else by now', async () => {
  worker.pending.mockResolvedValue({ ...bash, requestId: 'r2', input: { command: 'rm -rf dist' } });
  open();
  expect(await screen.findByText('rm -rf dist')).toBeVisible();
  expect(screen.queryByText('Allow once')).toBeNull();
  expect(screen.queryByText('Reject')).toBeNull();
});

it('takes no answer when the worker asks to edit another file by now', async () => {
  const data = { ...notice.data, kind: 'other', command: undefined };
  worker.pending.mockResolvedValue({ requestId: 'r2', toolName: 'Edit', input: { file_path: 'b.ts' } });
  open({ ...notice, body: 'Wants to edit a.ts', categoryIdentifier: 'mfReview', data } as never);
  expect(screen.getByText('Wants to edit a.ts')).toBeVisible();
  expect(await screen.findByText('Needs your permission')).toBeVisible();
  expect(screen.queryByText('Wants to edit a.ts')).toBeNull();
  expect(screen.queryByText('Reject')).toBeNull();
});

it('keeps the buttons when the answer doesn’t arrive', async () => {
  worker.send.mockRejectedValue(new TypeError('offline'));
  open();
  fireEvent.click(screen.getByText('Reject'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t send your answer');
  await waitFor(() => expect(screen.getByText('Reject').closest('button')).toBeEnabled());
});

it('shows a question without buttons, and nothing for a proposal', async () => {
  const asks = { ...notice, body: 'Asks: Which form?', categoryIdentifier: '', data: { ...notice.data, kind: '' } };
  worker.pending.mockRejectedValue(new TypeError('offline'));
  const { unmount } = open(asks);
  expect(screen.getByText('Which form?')).toBeVisible();
  expect(screen.queryByText('Allow once')).toBeNull();
  unmount();
  open({ ...asks, body: 'Proposes a new bot' });
  expect(screen.queryByTestId('pushed-request')).toBeNull();
});
