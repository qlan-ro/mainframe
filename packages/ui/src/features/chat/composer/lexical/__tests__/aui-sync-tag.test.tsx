/**
 * Guards the one react-lexical internal the chip field relies on: the tag its
 * `SyncPlugin` puts on runtime → editor syncs (copied in `aui-sync-tag.ts`
 * because the package does not export it). Mounts the real
 * `LexicalComposerInput` on a real external-store runtime. If an upstream
 * release renames the tag, this fails before ⌘Z after a send quietly starts
 * bringing the sent text back. The ⌘Z behaviour itself is checked in a
 * real browser by the harness (`benchmarks/lexical-chips`, "⌘Z after a send").
 */
import { useEffect } from 'react';
import { expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { AssistantRuntimeProvider, useAui, useExternalStoreRuntime, type ThreadMessage } from '@assistant-ui/react';
import { LexicalComposerInput } from '@assistant-ui/react-lexical';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  CLEAR_HISTORY_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  type LexicalEditor,
} from 'lexical';
import { ComposerBridgePlugin } from '../composer-lexical-plugins';
import { createLexicalComposerBridge } from '../lexical-bridge';

const NO_ARIA = {} as never;

function mount() {
  const ready: { editor?: LexicalEditor; aui?: ReturnType<typeof useAui> } = {};
  function Probe() {
    const [editor] = useLexicalComposerContext();
    const aui = useAui();
    useEffect(() => {
      Object.assign(ready, { editor, aui });
    }, [editor, aui]);
    return null;
  }
  function Harness() {
    const runtime = useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });
    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <LexicalComposerInput data-testid="field" submitMode="none">
          <ComposerBridgePlugin bridge={createLexicalComposerBridge()} aria={NO_ARIA} />
          <Probe />
        </LexicalComposerInput>
      </AssistantRuntimeProvider>
    );
  }
  render(<Harness />);
  return ready;
}

const editorText = (editor: LexicalEditor) => editor.getEditorState().read(() => $getRoot().getTextContent());

it('clears the undo history when the runtime empties the field (a send), and not when the user does', async () => {
  const ready = mount();
  await waitFor(() => expect(ready.editor).toBeDefined());
  const editor = ready.editor!;
  const clears = vi.fn(() => false);
  editor.registerCommand(CLEAR_HISTORY_COMMAND, clears, COMMAND_PRIORITY_CRITICAL);
  const typeText = (text: string) =>
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd();
          const selection = $getSelection();
          if ($isRangeSelection(selection)) selection.insertText(text);
        },
        { discrete: true },
      );
    });

  typeText('typed');
  act(() => {
    editor.update(() => $getRoot().clear().append($createParagraphNode()), { discrete: true });
  });
  expect(clears).not.toHaveBeenCalled();

  typeText('sent text');
  await waitFor(() => expect(ready.aui!.composer.getState().text).toBe('sent text'));
  act(() => ready.aui!.composer.setText(''));

  await waitFor(() => expect(editorText(editor)).toBe(''));
  expect(clears).toHaveBeenCalledTimes(1);
});
