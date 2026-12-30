import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { handOffDialogs } from '../hand-off-request';
import { showMove, type Move } from '../moves';
import { resetOutbox } from '../../chat/outbox/__tests__/outbox-kit';
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { recordsOf } from '../../chat/outbox/outbox';

const request = vi.fn();
let chatId = 'c1';
vi.mock('@/lib/api/http', () => ({ apiBase: () => 'http://source', request: (...a: unknown[]) => request(...a) }));
vi.mock('../../chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { chatConfig: { id: chatId, projectId: 'p1' } } }),
}));
vi.mock('../../chat/thread/DesktopThreadComposer', () => ({
  DesktopThreadComposer: () => <textarea data-testid="composer" />,
}));
vi.mock('../../chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));

const { MoveAwareComposer } = await import('../MoveAwareComposer');
const link = { moveId: 'm1', workerId: 'local', projectId: 'p9', fingerprint: 'fp' };

describe('MoveAwareComposer', () => {
  beforeEach(() => {
    request.mockReset();
    localStorage.clear();
    chatId = crypto.randomUUID();
  });

  it('keeps the ordinary composer for a session that has not moved', async () => {
    request.mockResolvedValue(null);
    render(<MoveAwareComposer variant="main" readOnly={false} />);
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith('GET', `http://source/api/chats/${chatId}/move`));
    expect(screen.getByTestId('composer')).toBeTruthy();
    expect(screen.queryByTestId('session-moved-note')).toBeNull();
  });

  it.each([
    ['a personal worker this desktop has not seen', `worker:${'c'.repeat(32)}`],
    ['a legacy link that cannot say which Mac', 'local'],
  ])('replaces the composer with a read-only marker for %s', async (_case, workerId) => {
    request.mockResolvedValue({ ...link, workerId });
    render(<MoveAwareComposer variant="main" readOnly={false} />);
    expect(await screen.findByText(/Continued on another worker · This original is read-only/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open session/ })).toBeTruthy();
    expect(screen.queryByTestId('composer')).toBeNull();
  });

  it('leaves the composer when the source cannot say', async () => {
    request.mockRejectedValue(new Error('offline'));
    render(<MoveAwareComposer variant="main" readOnly={false} />);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.getByTestId('composer')).toBeTruthy();
  });
});

it('a project worker continuation never looks like an unpaired personal worker', async () => {
  request.mockResolvedValue({ ...link, workerId: 'workspace:example' });
  render(<MoveAwareComposer variant="main" readOnly={false} />);
  expect((await screen.findByTestId('session-moved-note')).textContent).toMatch(/project worker/i);
});

describe('while the app moves the chat', () => {
  const problem = { title: 'Studio is offline or unreachable.', detail: '' };
  const again = { workerId: 'studio', projectId: 'p9', adapterId: 'codex', leftOut: ['.env'] };
  const show = (state: Move['state']) => {
    act(() => showMove({ moveId: 'm1', sourceId: 'local', chatId, to: 'Studio', state }));
    return render(<MoveAwareComposer variant="main" readOnly={false} />);
  };
  beforeEach(() => {
    chatId = crypto.randomUUID();
    request.mockReset().mockResolvedValue(null);
  });

  it.each([
    [{ kind: 'moving', phase: 'stage' }, /^Moving to Studio\. Copying.* Keep Mainframe open until it’s done\.$/, true],
    [{ kind: 'moving', phase: 'commit' }, /^Moving to Studio\. Handing the session over…$/, false],
    [{ kind: 'checking' }, /^Checking whether the session moved to Studio…$/, false],
    [{ kind: 'arriving', waiting: true }, /^Moved to Studio\. It opens there once Studio answers\.$/, false],
  ] as [Move['state'], RegExp, boolean][])('in %j a line takes the place of the message box', (state, text, stops) => {
    show(state);
    expect(screen.getByRole('status')).toHaveTextContent(text);
    expect(screen.queryByTestId('composer')).toBeNull();
    expect(screen.queryAllByRole('button', { name: 'Cancel' })).toHaveLength(stops ? 1 : 0);
  });

  it('gives the message box back with the reason, and tries again with the same choice', () => {
    const opened = vi.fn();
    handOffDialogs.addEventListener('open', opened, { once: true });
    show({ kind: 'failed', problem, again });
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t hand off. Studio is offline or unreachable.');
    expect(screen.getByTestId('composer')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((opened.mock.calls[0]![0] as CustomEvent).detail).toMatchObject({ request: { chatId, again } });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('composer')).toBeVisible();
  });

  it('says why a moved chat doesn’t open by itself', async () => {
    request.mockResolvedValue({ ...link, workerId: `worker:${'c'.repeat(32)}` });
    show({ kind: 'held', problem: { title: 'The files changed after the move.', detail: '' } });
    expect(await screen.findByTestId('session-moved-note')).toHaveTextContent('The files changed after the move.');
    expect(screen.getByRole('button', { name: 'Open session' })).toBeVisible();
    expect(screen.queryByTestId('composer')).toBeNull();
  });
});

it('names the worker again after a restart of the app', async () => {
  const id = `worker:${'d'.repeat(32)}`;
  localStorage.setItem('mf-worker-labels', JSON.stringify({ state: { [id]: 'Studio' }, version: 0 }));
  vi.resetModules();
  const restarted = await import('../MoveAwareComposer');
  request.mockResolvedValue({ ...link, workerId: id });
  render(<restarted.MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText(/Continued on Studio · This original is read-only/)).toBeTruthy();
});

it('still shows what was never sent once somebody else took the chat over, to copy or remove', async () => {
  resetOutbox();
  chatId = crypto.randomUUID();
  add({ chat: chatId, state: 'placed', message: { text: 'water the ferns' } });
  request.mockResolvedValue({ ...link, workerId: 'member:m-noah' });
  render(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByTestId('session-handed-off-note')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('water the ferns');
  expect(screen.getAllByRole('button')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Copy text' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Remove' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(recordsOf(chatId)).toEqual([]);
});
