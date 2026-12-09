/**
 * Quote Reference and Add Agent Context run against a real CM6 state and the real stores;
 * only the app around them is stubbed.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

let __threadId: string | undefined = 'thread-1';
let __delegation: unknown;
const composer = vi.hoisted(() => ({ getState: () => ({ text: 'typed' }), setText: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ composer }),
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({ threadListItem: __threadId ? { id: __threadId, custom: { delegation: __delegation } } : undefined }),
}));
const toast = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

import { draftItemsOf, useDraftContent } from '../../../chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '../../../chat/composer/segments/segment-store';
import { EditorContextMenu } from '../EditorContextMenu';

const DOC = 'one\ntwo\nthree\nfour';

/** A view over DOC with `from`..`to` selected. */
function viewOf(from: number, to = from): EditorView {
  return { state: EditorState.create({ doc: DOC, selection: { anchor: from, head: to } }) } as unknown as EditorView;
}

const addContext = (view: EditorView) => choose(view, 'editor-context-menu-add-context');

function choose(view: EditorView, item: string) {
  render(
    <EditorContextMenu filePath="src/auth.ts" viewRef={{ current: view }}>
      <div>editor content</div>
    </EditorContextMenu>,
  );
  fireEvent.contextMenu(screen.getByTestId('editor-context-menu'));
  fireEvent.click(screen.getByTestId(item));
}

describe('EditorContextMenu — Quote Reference', () => {
  it('quotes path:line (word), after what was typed, and adds no annotation', () => {
    __threadId = 'thread-1';
    useComposerSegments.setState({ byThread: {} });
    useDraftContent.setState({ byThread: {} });
    choose(viewOf(5), 'editor-context-menu-quote-ref');
    expect(useComposerSegments.getState().byThread['thread-1']).toMatchObject({
      committed: [{ text: 'typed' }],
      liveQuote: { text: 'src/auth.ts:2 (two)' },
    });
    expect(composer.setText).toHaveBeenCalledExactlyOnceWith('');
    expect(draftItemsOf('thread-1')).toEqual([]);
  });
});

describe('EditorContextMenu — Add Agent Context', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __threadId = 'thread-1';
    __delegation = undefined;
    useDraftContent.setState({ byThread: {} });
  });

  it('adds the selected lines to the message as a code annotation', () => {
    addContext(viewOf(5, 10));
    expect(draftItemsOf('thread-1')).toEqual([
      {
        id: expect.any(String),
        kind: 'code',
        filePath: 'src/auth.ts',
        startLine: 2,
        endLine: 3,
        lineContent: 'two\nthree',
        note: '',
      },
    ]);
  });

  it.each([
    { name: 'there is no session', setup: () => (__threadId = undefined), warning: 'Open a session first' },
    {
      name: 'the transcript is read-only',
      setup: () => (__delegation = { taskId: 't' }),
      warning: 'This session is read-only',
    },
  ])('warns and adds nothing when $name', ({ setup, warning }) => {
    setup();
    addContext(viewOf(5));
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(warning, expect.anything());
    expect(useDraftContent.getState().byThread).toEqual({});
  });
});
