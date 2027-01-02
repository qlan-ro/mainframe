import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SessionRequests } from '../SessionRequests';
import { setSessionNavigator } from '@/lib/session-nav';
import { Toaster } from '@/components/ui/sonner';
import { resetHostForTesting } from '@/lib/host';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { CredentialRequestToasts } from '../CredentialRequestToasts';
import { askFor, useCredentialRequests } from '../requests';
import { agentRequest, connect, FakeWorker } from './fake-worker';

let worker: FakeWorker;
beforeEach(() => {
  vi.useFakeTimers();
  worker = new FakeWorker();
  useUiPrefs.setState({ sidebarView: 'chats' });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setSessionNavigator(null);
  resetHostForTesting();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const titles = () =>
  [...document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"]) [data-title]')].map(
    (title) => title.textContent,
  );
async function show() {
  render(
    <>
      <Toaster />
      <CredentialRequestToasts />
    </>,
  );
  await wait(100);
}
const states = () => useCredentialRequests.getState().items.map((item) => item.state);

it('notices a request from an agent, opens it in the approval window and stops asking for attention', async () => {
  const app = connect(worker);
  await show();
  expect(titles()).toEqual([]);
  worker.waiting = [agentRequest()];
  await wait(5100);
  expect(titles()).toEqual(['“Fix login” wants to use “Staging API”']);
  expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent('Read only. In Website.');

  const navigate = vi.fn();
  setSessionNavigator(navigate);
  fireEvent.click(screen.getByTestId('credential-toast-open'));
  expect(navigate).toHaveBeenCalledWith('chat-1', undefined);
  fireEvent.click(screen.getByTestId('credential-toast-review'));
  await wait(500);
  expect(app.open).toHaveBeenCalledExactlyOnceWith('local', 'req-agent');
  expect(titles()).toEqual([]);

  // Closing the window decides nothing.
  act(() => app.ended({ workerId: 'local', requestId: 'req-agent', outcome: 'closed' }));
  expect(states()).toEqual(['waiting']);
  act(() => app.ended({ workerId: 'local', requestId: 'req-agent', outcome: 'approved' }));
  worker.end('req-agent', 'request_used');
  await wait(5100);
  expect(states()).toEqual(['approved']);
});

it('leaves a request waiting after Later, and shows no toast for one asked for here', async () => {
  connect(worker);
  worker.waiting = [agentRequest()];
  await show();
  fireEvent.click(screen.getByTestId('credential-toast-later'));
  await askFor({ action: 'replace_value', credentialId: 'cred-1' });
  await wait(5500);
  expect(titles()).toEqual([]);
  expect(states()).toEqual(['waiting', 'waiting']);
});

it.each([
  ['request_expired', 'expired'],
  ['request_used', 'answered'],
])('a waiting request that ends elsewhere with %s is %s, and its toast goes', async (code, state) => {
  connect(worker);
  worker.waiting = [agentRequest()];
  await show();
  expect(titles()).toHaveLength(1);
  worker.end('req-agent', code);
  await wait(5500);
  expect(states()).toEqual([state]);
  expect(titles()).toEqual([]);
});

it('folds many requests into one toast that leads to Settings', async () => {
  connect(worker);
  worker.waiting = ['a', 'b', 'c', 'd'].map(agentRequest);
  await show();
  expect(titles()).toEqual(['4 credential requests are waiting']);
  fireEvent.click(screen.getByTestId('credential-toast-review'));
  await wait(500);
  expect(useSettingsStore.getState().activeTab).toBe('credentials');
  expect(useUiPrefs.getState().sidebarView).toBe('settings');
  expect(titles()).toEqual([]);
});

it('stays quiet on the page that lists the requests', async () => {
  connect(worker);
  worker.waiting = [agentRequest()];
  useSettingsStore.setState({ activeTab: 'credentials' });
  useUiPrefs.setState({ sidebarView: 'settings' });
  await show();
  expect(titles()).toEqual([]);
  act(() => useUiPrefs.setState({ sidebarView: 'chats' }));
  await wait(100);
  expect(titles()).toHaveLength(1);
});

it('asks a project worker nothing', async () => {
  connect(worker, { id: 'workspace:one' });
  await show();
  expect(worker.calls).toEqual([]);
});

it('keeps the card in the requesting session after review until declined', async () => {
  const app = connect(worker);
  worker.waiting = [agentRequest()];
  await show();
  const session = render(<SessionRequests chatId="other" />);
  expect(screen.queryByRole('region', { name: 'Credential permission' })).toBeNull();
  session.rerender(<SessionRequests chatId="chat-1" />);
  fireEvent.click(screen.getByTestId('credential-review-req-agent'));
  await wait(500);
  act(() => app.ended({ workerId: 'local', requestId: 'req-agent', outcome: 'closed' }));
  expect(screen.getByRole('region', { name: 'Credential permission' })).toHaveTextContent(
    'Read only on api.example.com',
  );
  fireEvent.click(screen.getByTestId('credential-decline-req-agent'));
  await wait(500);
  expect(worker.waiting).toEqual([]);
  expect(screen.queryByRole('region', { name: 'Credential permission' })).toBeNull();
});

it('tells two requests for the same credential apart by what each one sends', async () => {
  connect(worker);
  const send = (id: string, line: string) => {
    const asked = agentRequest(id);
    return { ...asked, grant: { ...asked.grant!, duration: 'once' as const, send: line } };
  };
  worker.waiting = [
    send('one', 'DELETE https://api.example.com/items/1'),
    send('two', 'DELETE https://api.example.com/items/2'),
  ];
  await show();
  render(<SessionRequests chatId="chat-1" />);
  const cards = screen.getAllByRole('region', { name: 'Credential permission' });
  expect(cards.map((card) => within(card).getByText(/^DELETE /).textContent)).toEqual([
    'DELETE https://api.example.com/items/1',
    'DELETE https://api.example.com/items/2',
  ]);
});

it.each(['other_key', 'app_token_required'])('names the other Mac that approves its requests: %s', async (code) => {
  const app = connect(worker, { id: 'studio' });
  app.check.mockRejectedValue({ code, message: '' });
  worker.waiting = [agentRequest()];
  await show();
  expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent('Approve this on Studio.');
  expect(screen.queryByTestId('credential-toast-review')).toBeNull();
  const navigate = vi.fn();
  setSessionNavigator(navigate);
  fireEvent.click(screen.getByTestId('credential-toast-open'));
  expect(navigate).toHaveBeenCalledWith('chat-1', undefined);

  render(<SessionRequests chatId="chat-1" />);
  const card = screen.getByRole('region', { name: 'Credential permission' });
  expect(card).toHaveTextContent('Approve this on Studio.');
  expect(card).not.toHaveTextContent('separate window');
  expect(screen.queryByTestId('credential-review-req-agent')).toBeNull();
  fireEvent.click(screen.getByTestId('credential-decline-req-agent'));
  await wait(500);
  expect(worker.waiting).toEqual([]);
});

it('names the other Mac when many of its requests wait', async () => {
  const app = connect(worker, { id: 'studio' });
  app.check.mockRejectedValue({ code: 'other_key', message: '' });
  worker.waiting = ['a', 'b', 'c', 'd'].map(agentRequest);
  await show();
  expect(document.querySelector('[data-sonner-toast]')).toHaveTextContent('Approve them on Studio.');
});

it.each([
  ['a second Mac this one controls', 'studio', false],
  ['a server', 'box', true],
  ['a worker added over SSH', 'ssh:box', true],
])('keeps Review for %s', async (_what, id, plaintextAllowed) => {
  const app = connect(worker, { id });
  if (plaintextAllowed) app.check.mockRejectedValue({ code: 'other_key', message: '' });
  worker.status = { ...worker.status, plaintextAllowed };
  worker.waiting = [agentRequest()];
  await show();
  expect(screen.getByTestId('credential-toast-review')).toBeVisible();
});
