// @vitest-environment jsdom
/**
 * Composer submit to transcript re-pin, end to end: a real `Composer` hands
 * its message to the real `AcpChatController` (as the runtime's `onNew` does),
 * which announces the send; the real bottom pin of a reader who scrolled up
 * jumps back to the end. A prompt the daemon or another agent delivers into
 * the same chat leaves that reader where they are.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { Harness } from './composer-field-harness';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { useDraftContent } from '../draft-content/draft-content-store';
import { useThreadBottomPin } from '../../thread/use-thread-bottom-pin';
import { useScrollOwner } from '../../thread/use-scroll-owner';
import { createViewport, installPinDoubles } from '../../thread/__tests__/pin-viewport-fixture';
import { CHAT_ID, makeController, userMessageUpdate } from '../../controller/__tests__/acp-test-kit';
import { findField, pressKey, typeInto } from './composer-field-driver';

vi.mock('../../../../lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

installPinDoubles();

type Viewport = ReturnType<typeof createViewport>;

function mountPin(viewport: Viewport) {
  const { result } = renderHook(() => useThreadBottomPin(CHAT_ID));
  act(() => {
    result.current.viewportRef(viewport.element);
    result.current.contentRef(document.createElement('div'));
  });
  return () => result.current.isPinned();
}

function mountOwner(viewport: Viewport) {
  const { result } = renderHook(() => useScrollOwner(CHAT_ID, undefined));
  act(() => {
    result.current.setViewport(viewport.element);
    result.current.setContent(document.createElement('div'));
  });
  return () => result.current.isPinned();
}

beforeEach(() => {
  localStorage.clear();
  useDraftContent.setState({ byThread: {} });
});

it.each([
  ['the virtualized list’s bottom pin', mountPin],
  ['the plain list’s scroll owner', mountOwner],
])('only the reader’s own send brings them back to the end (%s)', async (_name, mount) => {
  const { ctrl, acpClient } = makeController();
  await ctrl.load();
  const viewport = createViewport();
  const isPinned = mount(viewport);
  act(() => viewport.scrollTo(250));
  expect(isPinned()).toBe(false);

  // Another agent's prompt, or one the daemon dispatches itself, is a transcript update, not a user send.
  act(() => acpClient.emitUpdate(CHAT_ID, userMessageUpdate('m1', 'prompt from another agent')));
  await act(async () => {
    await Promise.resolve();
  });
  expect(viewport.element.scrollTop).toBe(250);
  expect(isPinned()).toBe(false);

  render(<Harness onNew={(message) => ctrl.sendMessage(message)} />);
  const field = await findField();
  typeInto(field, 'hello there');
  pressKey(field, 'Enter');

  await waitFor(() => expect(acpClient.promptCalls).toHaveLength(1));
  expect(viewport.element.scrollTop).toBe(900);
  expect(isPinned()).toBe(true);
});
