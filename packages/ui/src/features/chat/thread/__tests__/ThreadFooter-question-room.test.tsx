/**
 * ThreadFooter — the room a pending question gets (PR #1083).
 *
 * The footer is bounded by the scrollport and leaves a strip of transcript
 * above it. While a question is pending it may take the strip, so the question
 * shows whole in a short window; any other gate keeps the full strip. jsdom
 * lays nothing out, so this pins the class contract; the fit at a 500 px window
 * is measured in the PR's headless renders.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

let __gateKind: string | undefined;

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) => sel({ threadListItem: { id: 'chat-1', status: 'regular' } }),
}));
vi.mock('../../composer/Composer', () => ({ Composer: () => <div data-testid="composer-stub" /> }));
vi.mock('../../composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));
vi.mock('../../composer/strips/DraftStrip', () => ({ DraftStrip: () => null }));
vi.mock('../../orchestration/AgentOutboxChip', () => ({ AgentOutboxChip: () => null }));
vi.mock('../DegradedChatCard', () => ({ DegradedChatCard: () => null }));
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => undefined }));
vi.mock('../../gates/ChatGateMount', () => ({
  ChatGateMount: (): ReactNode => (
    <div data-testid="chat-thread-gate-slot" data-chat-gate data-gate-kind={__gateKind} />
  ),
}));

import { ThreadFooter } from '../ThreadFooter';

const footer = () => screen.getByTestId('chat-thread-footer').parentElement!;

describe('ThreadFooter — room for a pending question', () => {
  it.each([
    ['a question', 'question'],
    ['another gate', undefined],
  ])('keeps the 2rem transcript strip, given up only while %s is pending', (_what, kind) => {
    __gateKind = kind;
    render(<ThreadFooter variant="main" readOnly={false} footerRef={() => {}} />);
    expect(footer()).toHaveClass('max-h-[calc(100cqh-2rem)]');
    // The variant matches only a question's slot, so a permission or plan gate keeps the full strip.
    expect(footer()).toHaveClass('has-data-[gate-kind=question]:max-h-[100cqh]');
    expect(screen.getByTestId('chat-thread-gate-slot').getAttribute('data-gate-kind')).toBe(kind ?? null);
  });
});
