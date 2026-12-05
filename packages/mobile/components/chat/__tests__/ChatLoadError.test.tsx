import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { ChatLoadError } from '../ChatLoadError';

describe('ChatLoadError', () => {
  it('names the failure and gives the reason', () => {
    const view = render(<ChatLoadError reason="The connection to the server was lost." onRetry={() => {}} />);

    expect(view.getByText('Couldn’t load this chat')).toBeTruthy();
    expect(view.getByTestId('chat-load-error-reason').textContent).toBe('The connection to the server was lost.');
  });

  it('offers a Retry that re-runs the open', () => {
    const onRetry = vi.fn();
    const view = render(<ChatLoadError reason="x" onRetry={onRetry} />);

    fireEvent.click(view.getByTestId('chat-load-retry'));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
