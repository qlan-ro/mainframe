import { readAloud } from '../../../lib/voice/read-aloud';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useNativeMessageActions } from './useNativeMessageActions';
import { composerDraftKey, useComposerDrafts } from '../../../store/composer-drafts';

const { show, copy } = vi.hoisted(() => ({ show: vi.fn(), copy: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  ActionSheetIOS: { showActionSheetWithOptions: show },
}));
vi.mock('../../../lib/voice/read-aloud', () => ({ readAloud: vi.fn() }));
vi.mock('../../../lib/copy', () => ({ copyText: copy }));

beforeEach(() => vi.clearAllMocks());

it('routes native choices and invalidates a sheet when the chat changes', () => {
  const opened = { current: 'first' };
  const injectJavaScript = vi.fn();
  const web = { current: { injectJavaScript } } as unknown as Parameters<typeof useNativeMessageActions>[3];
  const { result, rerender } = renderHook(
    ({ chatId }) => useNativeMessageActions('http://127.0.0.1/transcript.html', 'page', opened, web, chatId),
    { initialProps: { chatId: 'first' } },
  );
  result.current({
    version: 1,
    type: 'message-actions',
    chatId: 'first',
    text: 'Plant basil',
    markdown: '**Plant basil**',
    bookmark: { id: '1', label: 'Bookmark turn' },
  });
  const [options, choose] = show.mock.lastCall!;
  expect(options.options).toEqual([
    'Copy message',
    'Copy as Markdown',
    'Read aloud',
    'Quote into composer',
    'Bookmark turn',
    'Cancel',
  ]);
  choose(0);
  choose(1);
  choose(3);
  choose(4);
  expect(copy.mock.calls).toEqual([['Plant basil'], ['**Plant basil**']]);
  const { drafts } = useComposerDrafts.getState();
  expect(drafts[composerDraftKey(null, 'first')]?.quote).toBe('**Plant basil**');
  expect(injectJavaScript.mock.calls[0][0]).toContain('mainframeTranscriptAction?.("1", 0)');
  rerender({ chatId: 'second' });
  choose(4);
  expect(injectJavaScript).toHaveBeenCalledTimes(1);
});

it('titles a held link’s sheet with its path, copies here and runs the rest in the page', () => {
  const injectJavaScript = vi.fn();
  const web = { current: { injectJavaScript } } as unknown as Parameters<typeof useNativeMessageActions>[3];
  const page = 'http://127.0.0.1/transcript.html';
  const { result } = renderHook(() => useNativeMessageActions(page, 'page', { current: 'chat' }, web, 'chat'));
  result.current({
    version: 1,
    type: 'link-actions',
    chatId: 'chat',
    id: '7',
    title: '/repo/a.ts',
    items: [{ label: 'Copy absolute path', copy: '/repo/a.ts' }, { label: 'Open file' }],
  });
  const [options, choose] = show.mock.lastCall!;
  expect(options).toEqual({
    title: '/repo/a.ts',
    options: ['Copy absolute path', 'Open file', 'Cancel'],
    cancelButtonIndex: 2,
  });
  choose(0);
  expect(copy.mock.calls).toEqual([['/repo/a.ts']]);
  expect(injectJavaScript).not.toHaveBeenCalled();
  choose(1);
  expect(injectJavaScript.mock.calls[0][0]).toContain('mainframeTranscriptAction?.("7", 1)');
});

it('copies plain text and speaks the reply directly, only in the open chat', () => {
  const opened = { current: 'first' };
  const { result } = renderHook(() =>
    useNativeMessageActions('page', 'generation', opened, { current: null }, 'first'),
  );
  const event = {
    version: 1,
    type: 'message-actions',
    chatId: 'first',
    text: 'Plant basil',
    markdown: '**Plant basil**',
  } as const;
  result.current({ ...event, action: 'copy' });
  result.current({ ...event, action: 'read' });
  opened.current = 'second';
  result.current({ ...event, action: 'copy' });
  expect(copy.mock.calls).toEqual([['Plant basil']]);
  expect(readAloud).toHaveBeenCalledExactlyOnceWith('first', '**Plant basil**');
  expect(show).not.toHaveBeenCalled();
});
