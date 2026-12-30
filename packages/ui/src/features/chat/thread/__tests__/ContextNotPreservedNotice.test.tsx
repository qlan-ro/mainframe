import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';

const app = vi.hoisted(() => ({ chat: undefined as object | undefined }));
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => app.chat && { state: { chatConfig: app.chat } } }));

import { ContextNotPreservedNotice, type ContextNotPreservedNoticeProps } from '../ContextNotPreservedNotice';

const LOST = '2026-09-24T00:00:00.000Z';
/** In the side-chat panel: one line, keyed by the parent chat. */
const PANEL: ContextNotPreservedNoticeProps = { compact: true, testIdKey: 'parent-7' };
const PROVIDER: ContextNotPreservedNoticeProps = { ...PANEL, kind: 'provider-transcript' };
const setChat = (chat?: Partial<Chat>) => void (app.chat = chat && { id: 'chat-9', adapterId: 'claude', ...chat });
beforeEach(() => localStorage.clear());

it.each<[string, Partial<Chat> | undefined, ContextNotPreservedNoticeProps]>([
  ['there is no chat', undefined, {}],
  ['there is no chat for the provider’s note', undefined, PROVIDER],
  ['no context was lost', { contextLostAt: null }, {}],
])('shows nothing while %s', (_, chat, props) => {
  setChat(chat);
  expect(render(<ContextNotPreservedNotice {...props} />).container).toBeEmptyDOMElement();
});

it.each([
  ['in the chat', {}, 'chat-9'],
  ['in the side-chat panel', PANEL, 'parent-7'],
])('says the context was lost %s until it is dismissed, and again at the next loss', (_, props, key) => {
  setChat({ contextLostAt: LOST });
  const notice = () => screen.queryByTestId(`chat-context-not-preserved-${key}`);
  const view = render(<ContextNotPreservedNotice {...props} />);
  expect(notice()).toHaveTextContent('Earlier context was not preserved');
  fireEvent.click(screen.getByTestId(`chat-context-not-preserved-dismiss-${key}`));
  expect(notice()).toBeNull();
  view.unmount();
  const { rerender } = render(<ContextNotPreservedNotice {...props} />);
  expect(notice(), 'after a reload').toBeNull();
  setChat({ contextLostAt: '2026-09-25T00:00:00.000Z' });
  rerender(<ContextNotPreservedNotice {...props} />);
  expect(notice()).toBeInTheDocument();
});

it('says a provider without temporary sessions keeps its own transcript, with nothing to dismiss', () => {
  setChat({ contextLostAt: null });
  render(<ContextNotPreservedNotice {...PROVIDER} />);
  expect(screen.getByTestId('chat-provider-keeps-transcript-parent-7')).toHaveTextContent(
    /^This provider keeps its own transcript for this session\.$/,
  );
  expect(screen.queryByRole('button')).toBeNull();
});
