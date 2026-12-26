import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useOpenComposer } from '../../chat/outbox/open-composers';
import { useComposerSegments } from '../../chat/composer/segments/segment-store';
import { QuoteInMainChat } from '../QuoteInMainChat';

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: unknown) => unknown) =>
    select({
      threads: { threadItems: [{ id: 'slot', remoteId: 'parent' }] },
      message: { id: 'answer', role: 'assistant', content: [], createdAt: new Date(2026, 0, 5, 11, 42) },
    }),
  useAui: () => ({
    message: {
      getState: () => ({ id: 'answer', role: 'assistant', content: [{ type: 'text', text: 'Try a clock.' }] }),
    },
  }),
}));

it('quotes a side reply in the parent draft, under what was typed there', () => {
  const field = { text: 'About the other one' };
  renderHook(() =>
    useOpenComposer(
      'slot',
      () => ({ text: field.text, attachments: [] }),
      () => void (field.text = ''),
    ),
  );
  render(<QuoteInMainChat parentChatId="parent" />);
  fireEvent.click(screen.getByRole('button', { name: 'Quote in the main chat' }));
  const draft = useComposerSegments.getState().byThread.slot!;
  expect(draft.committed.map(({ text, quote }) => ({ text, quote }))).toEqual([
    { text: 'About the other one', quote: null },
  ]);
  expect(draft.liveQuote).toMatchObject({
    text: 'Try a clock.',
    source: expect.stringMatching(/^From the side chat, .*11:42/),
  });
  expect(field.text).toBe('');
});
