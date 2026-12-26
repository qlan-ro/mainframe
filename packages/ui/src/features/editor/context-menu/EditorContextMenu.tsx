/**
 * EditorContextMenu — shadcn context-menu wrapping the CM6 editor.
 *
 * Items:
 *   Copy              — copies the current selection to clipboard.
 *   Copy reference    — builds `path:line (word)` and writes to clipboard.
 *   Add to message    — adds the selected lines (or the cursor's line) to the
 *                       message being written, as a code annotation (C14).
 *   Quote reference   — quotes `path:line (word)` in the message being written.
 *   Go to definition  — ⌘-click equivalent via providers.getDefinition.
 *   Find All Refs     — calls providers.getReferences + shows the panel.
 *
 * Browser default context menu is suppressed by Radix ContextMenuTrigger.
 * `data-testid="editor-context-menu"` on the trigger wrapper.
 *
 * Props are intentionally minimal — the context (cursor position, word under
 * cursor) is read from the EditorView ref at the moment the menu opens.
 */
import { useCallback, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import { Copy, Quote, Code2, Search, MessageSquare, TextQuote } from 'lucide-react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import type { LspProviders, LspLocation } from '@/lib/lsp';
import { buildReferenceForCm, writeToClipboard } from '@/lib/editor/copy-reference';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useAddToDraft } from '../../chat/composer/draft-content/use-add-to-draft';
import { useAppendQuoteSegment } from '../../chat/composer/segments/use-append-quote-segment';
import { resolveCommentRange } from '../inline-comments/resolve-comment-range';
import { activeJumpHistory } from '../lsp/navigation';
import { ReferencesPanel } from '../lsp/references-panel';
import { fileUriToPath } from '@/lib/files/file-uri';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EditorContextMenuProps {
  /** Absolute file path of the file currently open in the editor. */
  filePath: string;
  /** A ref to the live EditorView — read-only from this component. */
  viewRef: React.RefObject<EditorView | null>;
  /** LSP provider seam. Omit to disable LSP menu items. */
  providers?: LspProviders;
  /** LSP config (required when providers is set). */
  lspConfig?: { projectId: string; language: string; lspReady?: boolean };
  /** The editor content (React children passed straight through). */
  children: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface CursorContext {
  /** CM6 0-based line number. */
  line: number;
  /** 0-based character offset within the line. */
  character: number;
  /** Word under the cursor (may be undefined). */
  word: string | undefined;
}

function readCursorContext(view: EditorView): CursorContext {
  const sel = view.state.selection.main;
  const docLine = view.state.doc.lineAt(sel.head);
  const line = docLine.number - 1; // 0-based
  const character = sel.head - docLine.from;

  // Try to extract the word under the cursor using the editor's word-at-range.
  let word: string | undefined;
  try {
    const wordRange = view.state.wordAt(sel.head);
    if (wordRange) {
      word = view.state.sliceDoc(wordRange.from, wordRange.to);
    }
  } catch {
    // wordAt may throw in edge cases (empty doc) — silently ignore.
  }

  return { line, character, word };
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function EditorContextMenu({ filePath, viewRef, providers, lspConfig, children }: EditorContextMenuProps) {
  const addToDraft = useAddToDraft();
  const appendQuoteSegment = useAppendQuoteSegment();
  // References panel visibility state.
  const [references, setReferences] = useState<LspLocation[] | null>(null);
  const [refSymbol, setRefSymbol] = useState<string | undefined>(undefined);
  // Capture cursor context when the menu opens (Radix fires onOpenChange(true)).
  const cursorRef = useRef<CursorContext | null>(null);

  const handleMenuOpen = useCallback(
    (open: boolean) => {
      if (!open) return;
      const view = viewRef.current;
      if (!view) return;
      cursorRef.current = readCursorContext(view);
    },
    [viewRef],
  );

  // ── Copy (selection) ─────────────────────────────────────────────────────

  const handleCopy = useCallback(async () => {
    const view = viewRef.current;
    if (!view) return;
    const sel = view.state.selection.main;
    const text = view.state.sliceDoc(sel.from, sel.to);
    if (text) {
      await writeToClipboard(text);
    }
  }, [viewRef]);

  // ── Copy reference ────────────────────────────────────────────────────────

  const handleCopyReference = useCallback(async () => {
    const ctx = cursorRef.current;
    if (!ctx) return;
    const ref = buildReferenceForCm(filePath, ctx.line, ctx.word);
    await writeToClipboard(ref);
  }, [filePath]);

  // ── Add to message ─────────────────────────────────────────────────────

  const handleAddToMessage = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    const { doc, selection } = view.state;
    const line = doc.lineAt(selection.main.from).number;
    addToDraft([{ kind: 'code', filePath, ...resolveCommentRange(view.state, line), note: '' }]);
  }, [filePath, viewRef, addToDraft]);

  // ── Quote reference ───────────────────────────────────────────────────────

  const handleQuoteReference = useCallback(() => {
    const ctx = cursorRef.current;
    if (!ctx) return;
    // The same `path:line (word)` string the Copy reference command uses.
    appendQuoteSegment(buildReferenceForCm(filePath, ctx.line, ctx.word));
  }, [filePath, appendQuoteSegment]);

  // ── Go to definition ──────────────────────────────────────────────────────

  const handleGoToDefinition = useCallback(async () => {
    const ctx = cursorRef.current;
    if (!ctx || !providers || !lspConfig?.lspReady) return;

    const position = { line: ctx.line, character: ctx.character };
    const fromEntry = { path: filePath, line: ctx.line, character: ctx.character };
    const history = activeJumpHistory();

    let locations: LspLocation[] = [];
    try {
      locations = await providers.getDefinition(lspConfig.projectId, lspConfig.language, {
        filePath,
        position,
      });
    } catch (err) {
      console.warn('[editor-context-menu] getDefinition failed', err);
      return;
    }

    const target = locations[0];
    if (!target) return;

    // Push BOTH the from-position and the destination onto the jump history
    // so back() returns origin and forward() returns destination.
    history.push(fromEntry);
    const targetPath = fileUriToPath(target.uri);
    const targetLine = target.range.start.line;
    const targetCharacter = target.range.start.character;
    history.push({ path: targetPath, line: targetLine, character: targetCharacter });
    emitSurfaceIntent({ type: 'open-file', path: targetPath, line: targetLine, character: targetCharacter });
  }, [filePath, providers, lspConfig]);

  // ── Find all references ───────────────────────────────────────────────────

  const handleFindReferences = useCallback(async () => {
    const ctx = cursorRef.current;
    if (!ctx || !providers || !lspConfig?.lspReady) return;

    const position = { line: ctx.line, character: ctx.character };
    let locations: LspLocation[] = [];
    try {
      locations = await providers.getReferences(lspConfig.projectId, lspConfig.language, {
        filePath,
        position,
        includeDeclaration: true,
      });
    } catch (err) {
      console.warn('[editor-context-menu] getReferences failed', err);
      return;
    }

    setRefSymbol(ctx.word);
    setReferences(locations);
  }, [filePath, providers, lspConfig]);

  const lspAvailable = Boolean(providers && lspConfig?.lspReady);

  return (
    <>
      <ContextMenu onOpenChange={handleMenuOpen}>
        <ContextMenuTrigger data-testid="editor-context-menu" asChild>
          {/* children must accept a ref — it's the editor host div */}
          <div className="contents">{children}</div>
        </ContextMenuTrigger>

        <ContextMenuContent data-testid="editor-context-menu-content" className="w-58">
          <ContextMenuGroup>
            <ContextMenuItem data-testid="editor-context-menu-copy" onSelect={() => void handleCopy()}>
              <Copy className="text-muted-foreground" />
              Copy
              <ContextMenuShortcut>⌘C</ContextMenuShortcut>
            </ContextMenuItem>

            {/* No chord label: nothing binds one to this action — it is reachable
                only from here — and ⌘⇧C now toggles the Chat surface, so
                advertising it would send you somewhere else entirely. */}
            <ContextMenuItem data-testid="editor-context-menu-copy-ref" onSelect={() => void handleCopyReference()}>
              <Quote className="text-muted-foreground" />
              Copy reference
            </ContextMenuItem>
          </ContextMenuGroup>

          <ContextMenuSeparator />

          <ContextMenuGroup>
            <ContextMenuItem
              data-testid="editor-context-menu-go-to-def"
              onSelect={() => void handleGoToDefinition()}
              disabledReason={lspAvailable ? undefined : 'Mainframe can’t follow code in this file yet'}
            >
              <Code2 className="text-muted-foreground" />
              Go to definition
              <ContextMenuShortcut>⌘Click</ContextMenuShortcut>
            </ContextMenuItem>

            <ContextMenuItem
              data-testid="editor-context-menu-find-refs"
              onSelect={() => void handleFindReferences()}
              disabledReason={lspAvailable ? undefined : 'Mainframe can’t follow code in this file yet'}
            >
              <Search className="text-muted-foreground" />
              Find all references
              <ContextMenuShortcut>⇧F12</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuGroup>

          <ContextMenuSeparator />

          <ContextMenuGroup>
            {/* The accent-ink items write into the composer, not the editor. */}
            <ContextMenuItem
              data-testid="editor-context-menu-add-context"
              onSelect={handleAddToMessage}
              className="text-accent-ink"
            >
              <MessageSquare className="text-accent-ink" />
              Add to message
            </ContextMenuItem>
            <ContextMenuItem
              data-testid="editor-context-menu-quote-ref"
              onSelect={handleQuoteReference}
              className="text-accent-ink"
            >
              <TextQuote className="text-accent-ink" />
              Quote reference
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>

      {/* References panel — rendered outside the context menu so it survives menu close. */}
      {references !== null && (
        <div className="absolute bottom-0 left-0 right-0 z-50 p-2">
          <ReferencesPanel locations={references} symbolName={refSymbol} onClose={() => setReferences(null)} />
        </div>
      )}
    </>
  );
}
