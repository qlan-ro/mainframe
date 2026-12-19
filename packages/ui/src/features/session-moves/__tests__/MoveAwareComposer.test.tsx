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

  it('replaces the composer with a read-only marker once the source confirms the move', async () => {
    request.mockResolvedValue(link);
    render(<MoveAwareComposer variant="main" readOnly={false} />);
    expect(await screen.findByText(/This Mac · this original is read-only/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open continuation/ })).toBeTruthy();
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
