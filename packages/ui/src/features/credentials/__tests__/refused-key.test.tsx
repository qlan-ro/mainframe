/** A service refuses a saved key: what the step says, and the card that replaces the key. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settledStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { toolRowFacts } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { resetHostForTesting } from '@/lib/host';
import { RefusedKeys } from '../RefusedKeys';
import { useRefusedKeys } from '../replace-key';
import { requestEnded, syncRequests } from '../requests';
import { connect, credential, FakeWorker } from './fake-worker';

const shown = vi.hoisted(() => ({ thread: { isRunning: false, messages: [] as object[] } }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (read: (state: object) => unknown) => read(shown),
}));

const call = (answer: object | string, fields: object = {}): ToolPart =>
  ({
    type: 'tool-call',
    toolCallId: 'call-1',
    toolName: 'mcp__mainframe__credential_request',
    args: { credential: 'Postbox', url: 'https://api.postbox.example/v1/messages?draft=1' },
    argsText: '',
    result: typeof answer === 'string' ? answer : JSON.stringify(answer),
    status: { type: 'complete' },
    ...fields,
  }) as unknown as ToolPart;
const answered = (httpStatus: number, fields?: object) => call({ status: 'answered', httpStatus }, fields);

it.each([
  ['refused', answered(401), 'refused, 401', 'failed'],
  ['forbidden', answered(403), 'refused, 403', 'failed'],
  ['answered', answered(200), 'answered', 'success'],
  ['answered with an error', answered(500), 'answered with an error, 500', 'success'],
  ['not approved yet', call({ status: 'waiting_for_approval' }), 'waiting for you', 'success'],
  ['declined', call('The user declined this.', { isError: true }), 'not sent', 'failed'],
])('says that the request was %s', (_case, part, receipt, status) => {
  const facts = toolRowFacts(part, settledStatus(part, new Set(), false));
  expect(facts).toMatchObject({ verb: 'Asked', target: 'api.postbox.example with “Postbox”', receipt, status });
});

const turn = (...content: ToolPart[]) => [
  { role: 'user', content: [] },
  { role: 'assistant', content },
];
let worker: FakeWorker;
let app: ReturnType<typeof connect>;
beforeEach(() => {
  worker = new FakeWorker();
  worker.credentials = [credential({ name: 'Postbox', updatedAt: '2026-03-03T12:00:00Z' })];
  app = connect(worker);
  useRefusedKeys.setState({ settled: new Set(), asked: {} });
  shown.thread = { isRunning: false, messages: turn(answered(401)) };
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetHostForTesting();
});

const card = () => screen.queryByRole('region', { name: 'Key refused' });
const retries = () => worker.calls.filter(({ path }) => path.includes('/retry/')).map(({ path }) => path);

async function replace() {
  fireEvent.click(await screen.findByTestId('refused-key-replace'));
  await waitFor(() => expect(app.open).toHaveBeenCalled());
  return app.open.mock.calls[0]![1];
}

it('has the agent try again once, after the new key is approved', async () => {
  render(<RefusedKeys chatId="chat-1" />);
  const requestId = await replace();
  expect(card()).toHaveTextContent('Last changed on March 3.');
  expect(retries()).toEqual([]);

  act(() => requestEnded({ workerId: 'local', requestId, outcome: 'approved' }));
  await waitFor(() => expect(retries()).toEqual(['/api/credentials/cred-1/retry/chat-1']));
  expect(card()).toBeNull();

  shown.thread = { isRunning: false, messages: turn(answered(401, { toolCallId: 'call-2' })) };
  render(<RefusedKeys chatId="chat-1" />);
  await screen.findByRole('region', { name: 'Key refused' });
  expect(retries()).toHaveLength(1);
});

it('tries again when the worker says first that the request is over', async () => {
  render(<RefusedKeys chatId="chat-1" />);
  const requestId = await replace();
  worker.end(requestId, 'request_used');
  worker.credentials = [credential({ name: 'Postbox', updatedAt: new Date(Date.now() + 1000).toISOString() })];
  await act(() => syncRequests());
  await waitFor(() => expect(retries()).toHaveLength(1));
});

it('sends nothing when the new key is declined, and keeps the card', async () => {
  render(<RefusedKeys chatId="chat-1" />);
  const requestId = await replace();
  act(() => requestEnded({ workerId: 'local', requestId, outcome: 'declined' }));
  await waitFor(() => expect(useRefusedKeys.getState().asked).toEqual({}));
  expect(retries()).toEqual([]);
  expect(card()).not.toBeNull();
});

it.each([
  ['the call says when it was refused', { timing: { startedAt: 1, completedAt: Date.parse('2026-03-05') } }, undefined],
  ['only its message has a time', {}, new Date('2026-03-05')],
])('goes once the key was replaced elsewhere (%s)', async (_case, timing, createdAt) => {
  const [asked, refused] = turn(answered(401, timing));
  shown.thread.messages = [asked!, { ...refused, createdAt }];
  const { unmount } = render(<RefusedKeys chatId="chat-1" />);
  await screen.findByRole('region', { name: 'Key refused' });
  unmount();

  worker.credentials = [credential({ name: 'Postbox', updatedAt: '2026-03-06T12:00:00Z' })];
  render(<RefusedKeys chatId="chat-1" />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(card()).toBeNull();
});

it('goes with Not now', async () => {
  render(<RefusedKeys chatId="chat-1" />);
  fireEvent.click(await screen.findByTestId('refused-key-later'));
  expect(card()).toBeNull();
});

it.each<[string, { isRunning?: boolean; messages: object[] }]>([
  ['while the agent works', { isRunning: true, messages: turn(answered(401)) }],
  ['after the same key worked', { messages: turn(answered(401), answered(200, { toolCallId: 'call-2' })) }],
  ['after a new message', { messages: [...turn(answered(401)), { role: 'user', content: [] }] }],
  ['for a key that may not do this', { messages: turn(answered(403)) }],
])('shows no card %s', async (_case, thread) => {
  shown.thread = { isRunning: false, ...thread };
  render(<RefusedKeys chatId="chat-1" />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(card()).toBeNull();
});
