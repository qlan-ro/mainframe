import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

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
    expect(screen.getByRole('button', { name: /Open chat/ })).toBeTruthy();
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

it('settles a missed confirmation without requiring the user to reopen the session', async () => {
  chatId = crypto.randomUUID();
  request.mockReset();
  const { moveRecords } = await import('../recovery');
  const { getActiveDaemon } = await import('@/lib/daemon/active-daemon');
  request.mockImplementation(async (method: string, url: string) =>
    method === 'POST' && url.endsWith('/resolve') ? link : null,
  );
  render(<MoveAwareComposer variant="main" readOnly={false} />);
  await vi.waitFor(() => expect(request).toHaveBeenCalled());
  const sourceId = getActiveDaemon().id;
  moveRecords.save({ ...link, chatId, sourceId, phase: 'committing' });
  expect(await screen.findByTestId('session-moved-note')).toBeTruthy();
  expect(screen.queryByTestId('composer')).toBeNull();
  expect(moveRecords.of(sourceId, chatId)).toHaveLength(0);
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
