'use client';

/**
 * Trigger-driven autocomplete for a plain text field: detection, navigation,
 * keyboard, insertion, and the combobox ARIA — independent of any editor.
 *
 * The composer feeds it through assistant-ui's composer-input plugin registry;
 * plain textareas feed it from their own change/select/keydown handlers.
 */

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { detectTrigger } from './detect';
import { computeNavigation } from './navigation';
import { insertDirective } from './selection';
import { typeOf, useHighlight } from './use-highlight';
import type { DetectedTrigger, TriggerConfig, TriggerEntry, TriggerItem } from './types';

/** The subset of a keyboard event the field consumes. */
export interface TriggerKeyEvent {
  readonly key: string;
  readonly shiftKey: boolean;
  preventDefault(): void;
}

export interface TriggerFieldAriaProps {
  role: 'combobox';
  'aria-autocomplete': 'list';
  'aria-haspopup': 'listbox';
  'aria-expanded': boolean;
  'aria-controls'?: string;
  'aria-activedescendant'?: string;
}

export interface TriggerField {
  /** True when there is something to show — the popover renders only then. */
  open: boolean;
  listboxId: string;
  /** The trigger whose token is currently active, for item test-ids. */
  trigger: TriggerConfig | null;
  entries: readonly TriggerEntry[];
  highlightedIndex: number;
  /** The arrow keys chose the highlighted row, so the list keeps it in view. */
  highlightedByArrow: boolean;
  ariaProps: TriggerFieldAriaProps;
  /** One id per entry: two rows can share an entry's id. */
  optionIds: readonly string[];
  /** Returns true when the key was consumed and the caller must not act on it. */
  handleKeyDown(e: TriggerKeyEvent): boolean;
  /** Dismisses the list and stops matching the current token. */
  close(): void;
  setCursorPosition(position: number): void;
  selectEntry(entry: TriggerEntry): void;
  highlightIndex(index: number): void;
}

export interface UseTriggerFieldOptions {
  value: string;
  onChange(next: string): void;
  triggers: readonly TriggerConfig[];
  /** When given, the caret is restored after an insertion (mouse picks fire no change event). */
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /**
   * A rich-text field inserts the pick itself (a chip node) instead of the
   * engine splicing text and calling `onChange`. Returns false when it found
   * no token to replace, which leaves the field untouched (the composer's chip field).
   */
  insert?(request: TriggerInsertRequest): boolean;
}

/** What a rich-text field needs to replace the token before its caret with a pick. */
export interface TriggerInsertRequest {
  char: string;
  item: TriggerItem;
  /** The formatter's text for the pick: what the wire body will carry. */
  directive: string;
  /** False for a drill-down pick (`@dir/`), which stays an open text token. */
  appendSpace: boolean;
}

interface ActiveTrigger {
  config: TriggerConfig;
  detected: DetectedTrigger;
}

const isItem = (entry: TriggerEntry): entry is TriggerItem => 'type' in entry;

/** First trigger char whose token ends at the cursor. Tokens can't overlap, so first match wins. */
function detectActive(triggers: readonly TriggerConfig[], value: string, cursor: number): ActiveTrigger | null {
  for (const config of triggers) {
    const detected = detectTrigger(value, config.char, cursor);
    if (detected) return { config, detected };
  }
  return null;
}

/** With no row to pick yet, Enter and Tab wait for a running search, which may still find what was typed. */
function waitsForSearch(e: TriggerKeyEvent, active: ActiveTrigger): boolean {
  if ((e.key !== 'Enter' && e.key !== 'Tab') || e.shiftKey) return false;
  return active.config.adapter.isSearching?.(active.detected.query) ?? false;
}

function optionIdsOf(listboxId: string, entries: readonly TriggerEntry[]): string[] {
  const seen = new Map<string, number>();
  return entries.map((entry) => {
    const name = `${typeOf(entry)}-${entry.id}`;
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    return `${listboxId}-option-${nth}-${name}`;
  });
}

export function useTriggerField({
  value,
  onChange,
  triggers,
  textareaRef,
  insert,
}: UseTriggerFieldOptions): TriggerField {
  const listboxId = useId();
  const [cursor, setCursor] = useState(0);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);

  const active = detectActive(triggers, value, cursor);
  const query = active?.detected.query ?? '';
  // Memoized because a search starts the source's fetch; async sources
  // invalidate by handing us a new adapter reference.
  const adapter = active?.config.adapter;
  const nav = useMemo(() => computeNavigation(adapter, query, activeCategoryId), [adapter, query, activeCategoryId]);
  const entries = nav.navigableList;
  const open = entries.length > 0;

  const scope = active && JSON.stringify([active.config.char, active.detected.offset, query, activeCategoryId]);
  const { index: highlightedIndex, byArrow, point, step } = useHighlight(entries, scope);

  const latest = { value, active, entries, highlightedIndex, activeCategoryId, query, onChange, insert };
  const snapshot = useRef(latest);
  snapshot.current = latest;

  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const position = pendingCaret.current;
    if (position == null) return;
    pendingCaret.current = null;
    const el = textareaRef?.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(position, position);
  });

  const close = useCallback(() => {
    setActiveCategoryId(null);
    // Rewinding the tracked cursor behind the trigger char is what stops
    // detection — the same mechanism the library's own close() used.
    const { active: current } = snapshot.current;
    if (current) setCursor(current.detected.offset);
  }, []);

  const selectEntry = useCallback((entry: TriggerEntry) => {
    const { active: current, value: text, onChange: emit, insert: insertRich } = snapshot.current;
    if (!current) return;
    if (!isItem(entry)) {
      setActiveCategoryId(entry.id);
      return;
    }
    const { config, detected } = current;
    const appendSpace = config.closeOnInsert?.(entry) ?? true;
    const directive = config.formatter.serialize(entry);
    if (insertRich) {
      // The field's own selection listener reports the new caret.
      if (!insertRich({ char: config.char, item: entry, directive, appendSpace })) return;
      setActiveCategoryId(null);
      config.onInserted?.(entry);
      return;
    }
    const next = insertDirective(text, config.char, detected, directive, { appendSpace });
    setActiveCategoryId(null);
    setCursor(next.cursor);
    pendingCaret.current = next.cursor;
    emit(next.text);
    config.onInserted?.(entry);
  }, []);

  const handleKeyDown = useCallback(
    (e: TriggerKeyEvent): boolean => {
      const current = snapshot.current;
      if (!current.active) return false;
      if (current.entries.length === 0 && waitsForSearch(e, current.active)) {
        e.preventDefault();
        return true;
      }
      // Escape and Backspace stay armed with no entries — a drilled-into
      // category may legitimately list nothing. Navigation/selection keys
      // fall through to the field's own behavior instead, matching "no
      // trigger were in play" for an unmatched token.
      if (current.entries.length === 0 && e.key !== 'Escape' && e.key !== 'Backspace') return false;

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          step(1);
          return true;
        case 'ArrowUp':
          e.preventDefault();
          step(-1);
          return true;
        case 'Enter':
        case 'Tab': {
          if (e.shiftKey) return false;
          e.preventDefault();
          const entry = current.entries[current.highlightedIndex];
          if (entry) selectEntry(entry);
          return true;
        }
        case 'Escape':
          e.preventDefault();
          close();
          return true;
        case 'Backspace':
          if (!current.activeCategoryId || current.query !== '') return false;
          e.preventDefault();
          setActiveCategoryId(null);
          return true;
        default:
          return false;
      }
    },
    [close, selectEntry, step],
  );

  const optionIds = useMemo(() => optionIdsOf(listboxId, entries), [listboxId, entries]);

  const highlighted = entries[highlightedIndex];
  return {
    open,
    listboxId,
    trigger: active?.config ?? null,
    entries,
    highlightedIndex,
    highlightedByArrow: byArrow,
    optionIds,
    handleKeyDown,
    close,
    setCursorPosition: setCursor,
    selectEntry,
    highlightIndex: point,
    ariaProps: {
      role: 'combobox',
      'aria-autocomplete': 'list',
      'aria-haspopup': 'listbox',
      'aria-expanded': open,
      ...(open && { 'aria-controls': listboxId }),
      ...(open && highlighted && { 'aria-activedescendant': optionIds[highlightedIndex] }),
    },
  };
}
