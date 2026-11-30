import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LoadErrorBanner } from '../ChatThreadIndicators';

const { retry } = vi.hoisted(() => ({ retry: vi.fn() }));
vi.mock('../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    retry,
    state: { loadState: { type: 'error', error: { code: -32603, message: 'invalid paginated history lineage' } } },
  }),
}));

it('shows the history error and runs Retry', () => {
  render(<LoadErrorBanner />);
  expect(screen.getByRole('alert')).toHaveTextContent('invalid paginated history lineage');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledOnce();
});
