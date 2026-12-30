import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { draftItemsOf } from '../../chat/composer/draft-content/draft-content-store';
import { DraftCards } from '../../chat/composer/draft-content/DraftCards';
import { QuoteInMainChat } from '../QuoteInMainChat';

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) =>
    select({
      threads: { threadItems: [{ id: 'slot', remoteId: 'parent' }] },
      message: { id: 'answer', role: 'assistant', content: [], createdAt: new Date(2026, 0, 5, 11, 42) },
    }),
  useAui: () => ({
    message: {
      getState: () => ({
        id: 'answer',
        role: 'assistant',
        content: [{ type: 'text', text: 'Try `Date` in **both**.' }],
      }),
    },
  }),
}));

it('quotes a side reply in the parent draft, as a card', () => {
  render(<QuoteInMainChat parentChatId="parent" />);
  fireEvent.click(screen.getByRole('button', { name: 'Quote in the main chat' }));
  expect(draftItemsOf('slot')).toEqual([
    expect.objectContaining({
      quote: 'Try `Date` in **both**.',
      source: expect.stringMatching(/^From the side chat, .*11:42/),
    }),
  ]);
  render(
    <TooltipProvider>
      <DraftCards threadId="slot" present={[]} editing={undefined} setEditing={() => {}} />
    </TooltipProvider>,
  );
  expect(screen.getByTestId('composer-quote-card')).toHaveTextContent('“Try Date in both.”Add a note');
});
