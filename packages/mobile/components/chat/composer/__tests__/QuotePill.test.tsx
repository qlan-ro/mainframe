import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Quote: Icon, X: Icon };
});

import { QuotePill } from '../QuotePill';

describe('QuotePill', () => {
  it('renders the quoted text', () => {
    const { getByText } = render(<QuotePill quote="the original message" onDismiss={vi.fn()} />);

    expect(getByText('the original message')).toBeTruthy();
  });

  it('calls onDismiss when the cancel button is pressed', () => {
    const onDismiss = vi.fn();
    const { getByTestId } = render(<QuotePill quote="the original message" onDismiss={onDismiss} />);

    fireEvent.click(getByTestId('composer-cancel-quote'));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
