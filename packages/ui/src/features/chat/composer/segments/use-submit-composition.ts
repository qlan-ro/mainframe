'use client';

/**
 * useSubmitComposition / useSendBlock — the one submit path for the
 * multi-quote composer (spec §2.3, 280-A6/A7), shared by all three entry
 * points: the send button, idle Enter (via `ComposerPrimitive.Root`'s composed
 * `onSubmit`), and the mid-run Enter interception in `Composer.tsx`.
 *
 * The two are split because only the enabled/disabled predicate needs the
 * live draft text: `useSubmitComposition` subscribes to nothing but the active
 * thread id, so typing a character no longer re-renders the whole composer —
 * `useSendBlock` is consumed inside the send button alone.
 *
 * `submit()`'s imperative read of text/attachments/runConfig goes through
 * `readLiveComposerState` (the live `ComposerRuntimeCore`), not the
 * tap-memoized `composer.getState()` snapshot. A stale read here would
 * silently drop the user's just-typed text, worse than the trigger-insertion
 * case that pattern was built for. The composition is read the same way, from
 * the store rather than a subscription, for the same reason.
 *
 * Session references (#240) are folded in HERE, between serialization and
 * append, so the optimistic echo and the daemon receive the identical body —
 * prepending them anywhere downstream would make the rendered message differ
 * from what the CLI was asked. This is also where the draft's bare `@<label>`
 * mentions become the wire `@session[<label>]` tokens the message renderer and
 * the reference lines read. Only labels the draft still mentions survive
 * (`prependSessionReferences` reads the tokens, not the store), so deleting a
 * token deletes its line; the empty-draft early return stays on the
 * pre-prepend text, since a stale record alone is not something to send.
 *
 * `composer.reset()` clears `runConfig` (and role/quote/attachments/text)
 * together (verified against the installed
 * `base-composer-runtime-core.js`), so `runConfig`/`attachments` are read
 * into locals before it runs.
 *
 * `aui.thread.append()` requires `CompleteAttachment[]`, but a
 * freshly-added attachment sits at `status: 'requires-action'` until
 * resolved — native `composer.send()` does this via the registered
 * `AttachmentAdapter.send()` before appending. We bypass `send()` (it can't
 * carry our composed multi-segment text), so `toCompleteAttachment` performs
 * the same status-flip inline; see its docstring for why this is safe
 * without an adapter round-trip.
 */
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { checkDraftNotes } from '@/features/review/use-place-draft-notes';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { readDraft, subscribeDrafts } from '../../runtime/take-drafts';
import { composerOnly, isEmptyDraft } from '../../runtime/draft-stash';
import { mfToast } from '@/lib/toast';
import { isKnowledgeCommand, saveKnowledgeCommand } from '@/features/projects/knowledge-command';
import { useAui, useAuiState } from '@assistant-ui/react';
import { isDraftSessionId } from '@/store/layout-persist';
import type { EnterWhileRunning } from '@/store/ui-prefs';
import { withSteer } from '../../controller/steer';
import { patchDraftConfig, useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { endRunOn, runOnBlocks, useRunOnBlocks } from '@/features/sessions/run-on/run-on-handoff';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { readLiveComposerState } from '../read-live-composer-state';
import { isAttachmentUnready, toCompleteAttachment, toUploadItems } from '../attachment-adapter';
import { NOTHING_BOUND } from '../draft-content/bound-content';
import type { DraftStash } from '../../runtime/draft-stash';
import { composeDraft } from '../draft-content/compose-message';
import { useDraftContent, useDraftItems } from '../draft-content/draft-content-store';
import { useSessionReferences } from '../sessions/session-reference-store';
import { submitBox } from '../../outbox/keep-box';
import { clearPlaced, getRecord, outboxMetadata, setupInBox } from '../../outbox/outbox';
import { useComposerSegments } from './segment-store';
import { useFileReferences, withFileReference } from '../../file-reference/file-reference-store';
import { refuseReference } from '../../file-reference/submit-guard';
import { serializeComposition } from './serialize-composition';

/** `steer` folds the message into the running turn; anything else sends or queues it (C9). */
export type SubmitComposition = (mode?: EnterWhileRunning) => void;

type Composer = ReturnType<typeof useAui>['composer'];

function plainNote(threadId: string, composer: Composer) {
  return isEmptyDraft(composerOnly(readDraft(threadId, [{ ...readLiveComposerState(composer), text: '' }])));
}

function submitKnowledge(threadId: string, composer: Composer, text: string) {
  const chat = chatControllerRegistry.get(threadId)?.getState().chatConfig;
  const runtime = composer.__internal_getRuntime?.();
  const current = watchPlace(threadId);
  void saveKnowledgeCommand(chat?.noProject ? undefined : chat?.projectId, text, plainNote(threadId, composer), () => {
    if (!current() || runtime !== composer.__internal_getRuntime?.()) return;
    if (readLiveComposerState(composer).text === text && plainNote(threadId, composer)) composer.reset();
  });
}

function keepUnsent(
  threadId: string,
  composer: Composer,
  draft: DraftStash,
  body: string,
  files: Parameters<typeof toUploadItems>[0],
) {
  const controller = chatControllerRegistry.get(threadId);
  const chat = !isDraftSessionId(threadId) || controller?.hasRemoteId() ? (controller?.getDaemonId() ?? threadId) : '';
  const config = controller?.getState().chatConfig;
  const fileReference = draft.rest?.file?.reference;
  const { items, references } = draft.rest?.bound ?? NOTHING_BOUND;
  const { text, attachments } = readLiveComposerState(composer);
  const uploads = toUploadItems(files);
  if (uploads.length !== (files?.length ?? 0)) return;
  return submitBox(chat || threadId, {
    message: {
      text: body.trim(),
      ...(uploads.length && { attachments: uploads }),
      ...(fileReference && { sendMeta: { turnContext: { fileReference } } }),
    },
    ...(!chat && { first: true as const }),
    ...(config && { temporary: config.temporary === true, projectId: config.projectId ?? undefined }),
    draft: {
      text,
      composition: draft.rest?.composition,
      items,
      attachments: [...attachments],
      references,
    },
    setup: draft.setup ?? setupInBox(chat || threadId),
  });
}

function contentAt(threadId: string, composer: Composer) {
  const { text, attachments } = readLiveComposerState(composer);
  const draft = readDraft(threadId, []);
  // The check itself may relocate anchored lines. The anchor stays the same.
  return JSON.stringify([draft, text, attachments], (_, value) => {
    if (value?.kind !== 'code' || !value.anchor) return value;
    return { ...value, startLine: undefined, endLine: undefined, locationState: undefined };
  });
}

function useCheckedNotes(threadId: string | undefined, submit: SubmitComposition): SubmitComposition {
  const { composer } = useAui();
  const visit = useRef(0);
  const pending = useRef<number | null>(null);
  useLayoutEffect(
    () => () => {
      visit.current++;
    },
    [threadId],
  );
  return (mode) => {
    if (!threadId || pending.current === visit.current) return;
    const checking = checkDraftNotes(threadId);
    if (!checking) return submit(mode);
    const here = watchPlace(threadId);
    const before = contentAt(threadId, composer);
    const started = visit.current;
    pending.current = started;
    void checking.then(() => {
      if (pending.current === started) pending.current = null;
      if (started === visit.current && here() && contentAt(threadId, composer) === before) return submit(mode);
      mfToast.error('Couldn’t send your message', {
        description:
          started !== visit.current || !here()
            ? 'You left the chat. It is still in the message box.'
            : 'The draft changed. Check it before sending again.',
      });
    });
  };
}

export function useSubmitComposition(): SubmitComposition {
  const connected = useIsConnected();
  const aui = useAui();
  const threadId = useActiveThreadId();

  return useCheckedNotes(threadId, (mode) => {
    if (!connected || threadId == null || runOnBlocks(threadId)) return;
    const composer = aui.composer;
    const state = readLiveComposerState(composer);
    if (state.attachments.some(isAttachmentUnready)) return;
    const draft = readDraft(threadId, []);
    const composition = draft.rest?.composition;

    const text = serializeComposition(composition?.committed ?? [], {
      quote: composition?.liveQuote?.text ?? null,
      text: state.text,
    });
    const task = draft.setup?.task;
    const { items, references } = draft.rest?.bound ?? NOTHING_BOUND;
    if (!task && text === '' && state.attachments.length === 0 && items.length === 0) return;

    if (isKnowledgeCommand(state.text)) {
      submitKnowledge(threadId, composer, state.text);
      return;
    }
    const chosen = draft.rest?.file;
    if (refuseReference(threadId, chosen)) return;
    const content = composeDraft(text, new Map(Object.entries(references)), items, task?.prompt);
    const attachments = [...content.attachments, ...state.attachments.map(toCompleteAttachment)];
    const asked = mode === 'steer' ? withSteer(state.runConfig) : state.runConfig;
    const runConfig = chosen ? withFileReference(asked, chosen.reference) : asked;
    const unsentId = keepUnsent(threadId, composer, draft, content.body, attachments);
    if (!unsentId) return;
    aui.thread.append({
      role: 'user',
      content: [{ type: 'text', text: content.body }],
      attachments,
      runConfig,
      metadata: outboxMetadata(unsentId),
    });
    if (task) patchDraftConfig(threadId, { task: undefined, taskKey: undefined });
    clearPlaced(getRecord(unsentId)?.chat ?? threadId);
    endRunOn(threadId);
    composer.reset();
    useComposerSegments.getState().clear(threadId);
    useDraftContent.getState().clear(threadId);
    useSessionReferences.getState().clear(threadId);
    useFileReferences.getState().clear(threadId, chosen);
  });
}

/** Why submit() would send nothing, in words; undefined when it would. */
export function useSendBlock(): string | undefined {
  const threadId = useActiveThreadId();
  const composition = useComposerSegments((s) => (threadId ? s.byThread[threadId] : undefined));
  const typed = useAuiState((s) => /\S/.test(s.composer?.text ?? ''));
  const itemCount = useDraftItems(threadId).length + (useDraftConfig(threadId ?? null)?.task ? 1 : 0);
  const unready = useAuiState((s) => s.composer?.attachments?.find(isAttachmentUnready)?.status?.type);
  const liveAttachmentCount = useAuiState((s) => s.composer?.attachments?.length ?? 0);
  const runOnBlocked = useRunOnBlocks(threadId);

  const quoted = composition?.liveQuote != null;
  const committed = composition?.committed.some((segment) => segment.quote != null || /\S/.test(segment.text)) ?? false;
  if (!useIsConnected()) return 'This worker is offline';
  if (unready) return unready === 'running' ? 'Wait until the file is read' : 'Remove the file that couldn’t be read';
  if (runOnBlocked) return 'Choose where it runs first';
  if (typed || quoted || committed || liveAttachmentCount > 0 || itemCount > 0) return undefined;
  return 'Write a message first';
}

/**
 * Whether the draft holds anything at all, sendable or not: whitespace, a quote, a blocked upload.
 * The composer offers Stop only when this is false.
 */
export function useHasDraft(): boolean {
  const threadId = useActiveThreadId();
  const composed = useSyncExternalStore(subscribeDrafts, () => {
    if (!threadId) return false;
    const draft = composerOnly(readDraft(threadId, []));
    // Deleting the last mention leaves its lookup entry behind.
    return !isEmptyDraft({
      ...draft,
      rest: draft.rest && { ...draft.rest, bound: { ...draft.rest.bound, references: {} } },
    });
  });
  const typed = useAuiState((s) => (s.composer?.text ?? '') !== '' || (s.composer?.attachments?.length ?? 0) > 0);
  return composed || typed;
}
