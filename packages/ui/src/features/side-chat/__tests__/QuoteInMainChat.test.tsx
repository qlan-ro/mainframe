import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useComposerSegments } from '../../chat/composer/segments/segment-store';
import { QuoteInMainChat } from '../QuoteInMainChat';

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ threads: { threadItems: [{ id: 'slot', remoteId: 'parent' }] } }),
  useAui: () => ({
    message: {
      getState: () => ({ id: 'answer', role: 'assistant', content: [{ type: 'text', text: 'Try a clock.' }] }),
    },
  }),
}));

it('quotes a side reply in the parent draft under its original local id', () => {
  render(<QuoteInMainChat parentChatId="parent" />);
  fireEvent.click(screen.getByRole('button', { name: 'Quote in the main chat' }));
  expect(useComposerSegments.getState().byThread.slot?.liveQuote?.text).toBe('Try a clock.');
});
