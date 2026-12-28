'use client';

/**
 * The composer's text field: the textarea under its colour overlay, or, with
 * the "Mentions and commands as chips" setting on (`ui-prefs.chipComposer`),
 * the Lexical chip field. The chip field loads on first use, so with the
 * setting off nothing about the textarea path changes.
 */
import {
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type RefObject,
  type KeyboardEvent,
} from 'react';
import { ComposerPrimitive, INTERNAL, useAuiState } from '@assistant-ui/react';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useBotMentions } from './bot-mentions';
import { composerCame, leavesFocus } from '@/features/sessions/navigation-turn';
import { VisitContext } from '@/lib/ui/put-away';
import { useUiPrefs } from '@/store/ui-prefs';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { ComposerAutofocus } from './composer-autofocus';
import { useTriggerFieldAria } from './triggers/trigger-field-aria-context';
import { focusOwningTranscript } from './focus-composer';
import { CommandArgument } from './triggers/CommandArgument';
import { ComposerHighlight } from './highlight/ComposerHighlight';
import { createLexicalComposerBridge, type LexicalComposerBridge } from './lexical/lexical-bridge';
import { LazyComposerLexicalField } from './lexical/lazy-fields';

const nativeSizing = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

/**
 * The textarea, split out so `useTriggerFieldAria()` resolves correctly:
 * `ComposerTriggers`'s provider is this element's ANCESTOR once mounted, but
 * only because THIS component's own render — not `Composer`'s — is what ends
 * up nested under it. Calling the hook in `Composer` directly reads it one
 * render too early, from `Composer`'s own tree position, above
 * `ComposerTriggers` entirely (`Composer` renders `ComposerTriggers`, not the
 * other way around) — props are baked at element-creation time and don't
 * recompute once the element mounts somewhere else.
 */
function ComposerInputField({
  textareaRef,
  onKeyDown,
  onFocusChange,
  placeholder,
  unfocused,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onFocusChange: (focused: boolean) => void;
  placeholder: string;
  /** Mounts without taking the keyboard, and takes it as usual from then on. */
  unfocused: boolean;
}) {
  const autoFocus = useContext(ComposerAutofocus);
  const [inert, setInert] = useState(unfocused);
  // Runs after the input's own focus effect, which does nothing on an inert field.
  useEffect(() => setInert(false), []);
  const triggerAria = useTriggerFieldAria();
  const plugins = INTERNAL.useComposerInputPluginRegistryOptional();
  // Escape leaves the composer and parks focus on the transcript (⌘L brings it
  // back). The `/` and `@` trigger menu owns Escape while a token is armed —
  // even with no matching entries, the trigger hook still consumes Escape to
  // disarm itself and calls preventDefault() on the SAME native event before
  // this handler runs (assistant-ui's plugin registry is consulted from a
  // document-level CAPTURE listener, which always fires before this bubble-
  // phase handler). Gating on `e.defaultPrevented` reads that fact off the
  // event itself; a React-context "armed" flag was tried first and dropped —
  // the trigger's own preventDefault() can land a state update (closing the
  // token) whose re-render commits, via a microtask checkpoint, in the gap
  // between the two listeners, so the context value this handler closes over
  // is already stale by the time it runs. No preventDefault of our own here:
  // the session panel and files panel dismiss themselves on a document-level
  // Escape listener gated on `!event.defaultPrevented`, and React's synthetic
  // handler (attached below `document`) would otherwise stand them down
  // before that listener runs.
  //
  // `cancelOnEscape={false}` below turns off aui's OWN document-level Escape
  // handler (`useEscapeKeydown` in ComposerPrimitive.Input), which calls the
  // runtime's onCancel whenever `composer.canCancel` is true — and aui's
  // "cancel" capability is `onCancel !== undefined`, a static flag for
  // "the app supports cancelling", not `isRunning` (verified against
  // ExternalStoreThreadRuntimeCore's capabilities.cancel). So it fires on
  // every idle-chat Escape too: our onCancel calls controller.cancel(), which
  // optimistically marks the run cancelling; on a chat with nothing to
  // interrupt the daemon never broadcasts a stop, and the client-side
  // "Working…" indicator strands running. Escape stays focus-park only; the
  // Stop button is the one real way to cancel a run.
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Escape' && !e.defaultPrevented && focusOwningTranscript(e.currentTarget)) {
        return;
      }
      // aui asks the `/` and `@` list only after `onKeyDown`, which sends on a mid-run Enter.
      const composing = e.nativeEvent.isComposing || e.keyCode === 229;
      if (e.key === 'Enter' && !composing && plugins?.getPlugins().some((plugin) => plugin.handleKeyDown(e))) return;
      onKeyDown(e);
    },
    [onKeyDown, plugins],
  );
  return (
    <ComposerPrimitive.Input
      {...(nativeSizing && { asChild: true, children: <textarea className="field-sizing-content" /> })}
      ref={textareaRef}
      data-testid="chat-composer-input"
      data-slot="input-group-control"
      data-mf-composer-input
      data-noring
      cancelOnEscape={false}
      unstable_focusOnThreadSwitched={false}
      onKeyDown={handleKeyDown}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      placeholder={placeholder}
      rows={1}
      autoFocus={autoFocus}
      inert={inert}
      className="relative block w-full resize-none overflow-hidden bg-transparent px-1 pt-0.5 pb-2 font-sans text-composer-input text-transparent caret-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
      {...triggerAria}
    />
  );
}

function useMountsUnfocused(): boolean {
  const threadId = useActiveThreadId();
  const visit = useContext(VisitContext);
  const [unfocused] = useState(() => leavesFocus(threadId) || visit?.leavesKeyboard() === true);
  useEffect(() => composerCame(threadId), [threadId]);
  useEffect(() => visit?.composerCame(), [visit]);
  return unfocused;
}

export function useChipFieldBridge(): LexicalComposerBridge | null {
  const chips = useUiPrefs((s) => s.chipComposer);
  const botMentions = useBotMentions() !== null;
  const enabled = chips || botMentions;
  return useMemo(() => (enabled ? createLexicalComposerBridge(botMentions) : null), [enabled, botMentions]);
}

/** Holds the field's first line while the chip field loads, so the card does not jump. */
function ChipFieldFallback({ placeholder }: { placeholder: string }) {
  return (
    <div aria-hidden className="px-1 pt-0.5 pb-2 font-sans text-composer-input text-muted-foreground">
      {placeholder}
    </div>
  );
}

/** The key that comes here, after the placeholder while ⌘ is held. */
function FocusKey({ placeholder }: { placeholder: string }) {
  const chord = useKeybindingsStore(() => chordHint('chat.focus-composer'));
  const revealed = useIndexHintsStore((s) => s.revealed);
  const empty = useAuiState((s) => !s.composer.text);
  const side = useSideChatScope() !== null;
  const key = chord?.replace(/^(⌘|Ctrl\+)/, '');
  if (!revealed || !empty || side || !placeholder || !key || key === chord) return null;
  return (
    <div
      aria-hidden
      data-testid="chat-composer-focus-key"
      className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 px-1 pt-0.5 text-composer-input"
    >
      <span className="invisible min-w-0 truncate">{placeholder}</span>
      <kbd className="shrink-0 rounded-sm bg-tooltip px-1 font-sans text-meta text-tooltip-foreground">{key}</kbd>
    </div>
  );
}

export function ComposerField({
  bridge,
  textareaRef,
  placeholder,
  onKeyDown,
  onEnter,
  onShiftTab,
}: {
  bridge: LexicalComposerBridge | null;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
  /** The textarea's key handler (mid-run Enter, ⇧⇥). */
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** The chip field's ↵: it sends through the card, idle or running. */
  onEnter: (altKey: boolean) => void;
  onShiftTab: () => void;
}) {
  const autoFocus = useContext(ComposerAutofocus);
  // The project's bots load after the textarea shows: the chip field that replaces it keeps its focus, and takes none.
  const [textareaFocused, setTextareaFocused] = useState<boolean>();
  const unfocused = useMountsUnfocused();
  if (!bridge) {
    return (
      <>
        <ComposerHighlight />
        <CommandArgument />
        <FocusKey placeholder={placeholder} />
        <ComposerInputField
          textareaRef={textareaRef}
          onKeyDown={onKeyDown}
          onFocusChange={setTextareaFocused}
          placeholder={placeholder}
          unfocused={unfocused}
        />
      </>
    );
  }
  return (
    <Suspense fallback={<ChipFieldFallback placeholder={placeholder} />}>
      <CommandArgument chips />
      <FocusKey placeholder={placeholder} />
      <ComposerAutofocus.Provider value={textareaFocused ?? (autoFocus && !unfocused)}>
        <LazyComposerLexicalField bridge={bridge} placeholder={placeholder} onEnter={onEnter} onShiftTab={onShiftTab} />
      </ComposerAutofocus.Provider>
    </Suspense>
  );
}
