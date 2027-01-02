import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { historyField, redoDepth, undoDepth } from '@codemirror/commands';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { LangPackId } from '@/lib/editor/file-types';
import { applyValueUpdate, externalValueUpdate } from '@/lib/editor/apply-value-update';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { editorViewKey, useEditorStore } from '@/store/editor';
import { useTheme } from '@/store/theme';
import { buildBaseExtensions, createEditorCompartments, makeWarmTheme, resolveLanguage } from './cm-setup';
import { createNavigationKeymap } from './lsp/navigation';

/** Scroll a line/character position into view and place the cursor there. */
function revealPosition(view: EditorView, line: number, character: number): void {
  try {
    // CM6 lines are 1-based; LSP lines are 0-based.
    const docLine = view.state.doc.line(line + 1);
    const pos = Math.min(docLine.from + character, docLine.to);
    view.dispatch({
      selection: { anchor: pos, head: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
  } catch (err) {
    // Out-of-range line numbers on a freshly loaded doc — expected on edge cases.
    console.warn('[CmEditor] revealPosition skipped:', err);
  }
}

// ── Component ────────────────────────────────────────────────────────────────

export interface EditorHistory {
  key: string;
  value: string;
  history: unknown;
}

export interface CmEditorProps {
  historyRef?: RefObject<EditorHistory | null>;
  documentKey?: string;
  value: string;
  language: LangPackId;
  readOnly: boolean;
  onChange: (value: string) => void;
  path: string;
  /**
   * Optional extra extensions (e.g. LSP hover/diagnostics, comment gutter).
   * Reconfigured via a Compartment whenever the prop identity changes, so LSP
   * extensions built after `lspReady` flips true are applied to the live view.
   */
  extraExtensions?: Extension[];
  /**
   * Ref callback for callers that need direct EditorView access (e.g. to
   * dispatch addCommentEffect from outside the CM6 extension system).
   */
  onViewReady?: (view: EditorView) => void;
  /**
   * Called when the user presses Cmd/Ctrl+S. The editor passes the current
   * document value; the parent should persist it and clear dirty state.
   * When provided, the browser default (page save dialog) is suppressed.
   */
  onSave?: (value: string) => void;
  /**
   * Called whenever the cursor position changes (selection change). Arguments
   * are 1-based line and column numbers. Used by EditorTab to drive the
   * Ln/Col status display in ViewerShell.
   */
  onCursorChange?: (line: number, col: number) => void;
}

type Compartments = ReturnType<typeof createEditorCompartments>;

function fileText(state: EditorState, source: string): string {
  const separator = source.match(/\r\n?|\n/)?.[0];
  return state.doc.sliceString(0, state.doc.length, separator);
}

function editorExtensions(props: RefObject<CmEditorProps>, compartments: Compartments) {
  const { language, readOnly, extraExtensions } = props.current;
  return [
    ...buildBaseExtensions(),
    compartments.theme.of(makeWarmTheme(useTheme.getState().resolvedMode === 'dark')),
    compartments.lang.of(resolveLanguage(language)),
    compartments.readOnly.of(EditorState.readOnly.of(readOnly)),
    EditorView.updateListener.of((update) => {
      const external = update.transactions.some((tr) => tr.annotation(externalValueUpdate));
      if (update.docChanged && !external) props.current.onChange(fileText(update.state, props.current.value));
      if (update.selectionSet || update.docChanged) {
        const pos = update.state.selection.main.head;
        const line = update.state.doc.lineAt(pos);
        props.current.onCursorChange?.(line.number, pos - line.from + 1);
      }
    }),
    keymap.of([
      {
        key: 'Mod-s',
        run(view) {
          if (!props.current.onSave) return false;
          props.current.onSave(fileText(view.state, props.current.value));
          return true;
        },
      },
    ]),
    createNavigationKeymap(),
    compartments.extra.of(extraExtensions ?? []),
  ];
}

function restorePosition(view: EditorView, key: string, documentKey: string) {
  const store = useEditorStore.getState();
  const target = store.consumeRevealTarget(key);
  if (target) return revealPosition(view, target.line, target.character);
  const saved = store.getViewState(documentKey);
  if (!saved) return;
  const length = view.state.doc.length;
  view.dispatch({
    selection: {
      anchor: Math.min(saved.selectionAnchor, length),
      head: Math.min(saved.selectionHead, length),
    },
  });
  view.scrollDOM.scrollTop = saved.scrollTop;
}

function useEditorView(props: CmEditorProps, key: string, compartments: Compartments) {
  const { historyRef, documentKey = key } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  }, [props]);
  useEffect(() => {
    if (!hostRef.current) return;
    const doc = latest.current.value;
    const extensions = editorExtensions(latest, compartments);
    const saved = historyRef?.current;
    if (saved?.key === documentKey && saved.value === doc) {
      extensions.push(historyField.init(() => saved.history));
    }
    if (historyRef) historyRef.current = null;
    const state = EditorState.create({ doc, extensions });
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    latest.current.onViewReady?.(view);
    restorePosition(view, key, documentKey);
    return () => {
      const { main } = view.state.selection;
      if (historyRef && (undoDepth(view.state) || redoDepth(view.state))) {
        historyRef.current = {
          key: documentKey,
          value: fileText(view.state, latest.current.value),
          history: view.state.field(historyField),
        };
      }
      useEditorStore.getState().saveViewState(documentKey, {
        selectionAnchor: main.anchor,
        selectionHead: main.head,
        scrollTop: view.scrollDOM.scrollTop,
      });
      view.destroy();
      viewRef.current = null;
    };
  }, [key, documentKey, historyRef, compartments]);
  return { hostRef, viewRef };
}

export function CmEditor(props: CmEditorProps) {
  const { path, language, readOnly, value, extraExtensions } = props;
  const [compartments] = useState(createEditorCompartments);
  const resolvedMode = useTheme((s) => s.resolvedMode);
  const key = useActiveBasesStore(({ bases, scopeKey }) => editorViewKey(path, scopeKey, bases));
  const pending = useEditorStore((s) => s.getRevealTarget(key));
  const { hostRef, viewRef } = useEditorView(props, key, compartments);

  useEffect(() => {
    if (viewRef.current) applyValueUpdate(viewRef.current, value);
  }, [value, viewRef]);

  useEffect(() => {
    if (!pending || !viewRef.current) return;
    const target = useEditorStore.getState().consumeRevealTarget(key);
    if (target) revealPosition(viewRef.current, target.line, target.character);
  }, [pending, key, viewRef]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.lang.reconfigure(resolveLanguage(language)) });
  }, [language, compartments, viewRef]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly, compartments, viewRef]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.extra.reconfigure(extraExtensions ?? []) });
  }, [extraExtensions, compartments, viewRef]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: compartments.theme.reconfigure(makeWarmTheme(resolvedMode === 'dark')) });
  }, [resolvedMode, compartments, viewRef]);

  return <div ref={hostRef} data-testid="editor-code" className="mf-editor-selectable h-full min-h-0 flex-1" />;
}
