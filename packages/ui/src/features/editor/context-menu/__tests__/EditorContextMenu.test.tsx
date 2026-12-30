/**
 * Add to message runs against a real CM6 state and the real stores;
 * only the app around them is stubbed.
 */
import { describe, expect, it, onTestFinished, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ComposerAttachments } from '@/features/chat/composer/attachments/ComposerAttachmentStrip';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import type { LspProviders } from '@/lib/lsp';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';

let __threadId: string | undefined = 'thread-1';
let __delegation: unknown;
const composer = vi.hoisted(() => ({ getState: () => ({ text: 'typed' }), setText: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({
  ComposerPrimitive: { Attachments: () => null },
  useAui: () => ({ composer }),
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({
      threadListItem: __threadId ? { id: __threadId, custom: { delegation: __delegation } } : undefined,
      composer: { attachments: [] },
    }),
}));
const toast = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));

import { draftItemsOf, useDraftContent } from '../../../chat/composer/draft-content/draft-content-store';
import { createNavigationKeymap } from '../../lsp/navigation';
import { EditorContextMenu } from '../EditorContextMenu';

const DOC = 'one\ntwo\nthree\nfour';

/** A view over DOC with `from`..`to` selected. */
function viewOf(from: number, to = from): EditorView {
  return { state: EditorState.create({ doc: DOC, selection: { anchor: from, head: to } }) } as unknown as EditorView;
}

const addContext = (view: EditorView) => choose(view, 'editor-context-menu-add-context');

const LSP = { projectId: 'p', language: 'typescript', lspReady: true };

function choose(view: EditorView, item: string, providers?: Partial<LspProviders>) {
  render(
    <EditorContextMenu
      filePath="src/auth.ts"
      viewRef={{ current: view }}
      providers={providers as LspProviders | undefined}
      lspConfig={LSP}
    >
      <div>editor content</div>
    </EditorContextMenu>,
  );
  fireEvent.contextMenu(screen.getByTestId('editor-context-menu'));
  fireEvent.click(screen.getByTestId(item));
}

it('offers code navigation only in a language that has a server', () => {
  const menu = (lspConfig?: typeof LSP) => (
    <EditorContextMenu filePath="src/auth.rs" viewRef={{ current: viewOf(5) }} lspConfig={lspConfig}>
      <div>editor content</div>
    </EditorContextMenu>
  );
  const rows = () => screen.getAllByRole('menuitem').map((row) => row.textContent);
  const { rerender } = render(menu());
  fireEvent.contextMenu(screen.getByTestId('editor-context-menu'));
  expect(rows()).toEqual(['Copy⌘C', 'Copy reference', 'Add to message']);
  rerender(menu(LSP));
  expect(rows()).toEqual(
    expect.arrayContaining([expect.stringMatching('Go to definition'), expect.stringMatching('Find all references')]),
  );
});

describe('EditorContextMenu — Add to message', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __threadId = 'thread-1';
    __delegation = undefined;
    useDraftContent.setState({ byThread: {} });
  });

  it('lets the user type into the new note after the editor menu closes', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <ComposerAttachments />
        <EditorContextMenu filePath="src/auth.ts" viewRef={{ current: viewOf(5) }} lspConfig={LSP}>
          <textarea aria-label="Editor" />
        </EditorContextMenu>
      </TooltipProvider>,
    );
    const editor = screen.getByLabelText('Editor');
    editor.focus();
    fireEvent.contextMenu(editor);
    await user.click(screen.getByTestId('editor-context-menu-add-context'));
    await user.keyboard('Explain this');
    expect(screen.getByTestId('composer-note-input')).toHaveValue('Explain this');
  });

  it.each([
    { name: 'part of two lines', to: 10 },
    { name: 'up to the start of the line after them', to: 14 },
  ])('adds the selected lines to the message as a code annotation: $name', ({ to }) => {
    addContext(viewOf(5, to));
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

describe('EditorContextMenu — Go to definition', () => {
  it('leaves a jump that Back undoes only in the project or worktree it was made in', async () => {
    const intents: SurfaceIntent[] = [];
    onTestFinished(onSurfaceIntent((intent) => intents.push(intent)));
    const show = (scope: string) =>
      useActiveBasesStore.getState().setActiveBases({ projectPath: `/${scope}` }, `${scope}:/${scope}`);
    const editor = new EditorView({ extensions: createNavigationKeymap() });
    // jsdom sets navigator.platform = "" so CM6 treats Mod as Ctrl.
    const back = new KeyboardEvent('keydown', { key: 'ArrowLeft', keyCode: 37, ctrlKey: true, altKey: true });
    const start = { line: 8, character: 2 };
    const getDefinition = async () => [{ uri: 'file:///a/src/user.ts', range: { start, end: start } }];

    show('a');
    choose(viewOf(5), 'editor-context-menu-go-to-def', { getDefinition });
    await waitFor(() => expect(intents).toEqual([{ type: 'open-file', path: '/a/src/user.ts', ...start }]));
    show('b');
    runScopeHandlers(editor, back, 'editor');
    expect(intents).toHaveLength(1);
    show('a');
    runScopeHandlers(editor, back, 'editor');
    expect(intents[1]).toEqual({ type: 'open-file', path: 'src/auth.ts', line: 1, character: 1 });
  });
});
