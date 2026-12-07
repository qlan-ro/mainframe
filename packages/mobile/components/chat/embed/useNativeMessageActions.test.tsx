import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useNativeMessageActions } from './useNativeMessageActions';
import { useComposerQuoteStore } from '../../../store/composer-quote';

const { show, copy } = vi.hoisted(() => ({ show: vi.fn(), copy: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  ActionSheetIOS: { showActionSheetWithOptions: show },
}));
vi.mock('../../../lib/copy', () => ({ copyText: copy }));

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
    'Quote into composer',
    'Bookmark turn',
    'Cancel',
  ]);
  choose(0);
  choose(1);
  choose(2);
  choose(3);
  expect(copy.mock.calls).toEqual([['Plant basil'], ['**Plant basil**']]);
  expect(useComposerQuoteStore.getState().quote).toBe('**Plant basil**');
  expect(injectJavaScript.mock.calls[0][0]).toContain('mainframeTranscriptBookmark?.("1")');
  rerender({ chatId: 'second' });
  choose(3);
  expect(injectJavaScript).toHaveBeenCalledTimes(1);
});
