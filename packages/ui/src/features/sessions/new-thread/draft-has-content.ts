import type { AssistantClient, ThreadComposerRuntime } from '@assistant-ui/react';
import { recordsOf } from '@/features/chat/outbox/outbox';
import { isEmptyDraft } from '@/features/chat/runtime/draft-stash';
import { readDraft } from '@/features/chat/runtime/take-drafts';
import { isDraftHeld } from './held-drafts';

/** `aui.composer` is the shown chat's, and is empty for a moment during a switch: this reads the thread's own. */
function withComposer<T>(
  threads: AssistantClient['threads'],
  id: string,
  run: (composer: ThreadComposerRuntime) => T,
): T | undefined {
  try {
    const runtime = threads.__internal_getAssistantRuntime?.();
    return runtime && run(runtime.threads.getById(id).composer);
  } catch (error) {
    console.warn('[sessions] could not reach the composer of a draft', error);
    return undefined;
  }
}

/** Drops the text and files of a new session: its slot, composer included, is the next one's. */
export function emptyDraftComposer(threads: AssistantClient['threads'], id: string): void {
  void withComposer(threads, id, (composer) => composer.reset());
}

/** Whether a new session holds anything the user would miss: text, files, quotes, captures, a message that did not go out or voice. */
export function draftHasContent(threads: AssistantClient['threads'], id: string): boolean {
  if (isDraftHeld(id)) return true;
  const composer = withComposer(threads, id, (runtime) => runtime.getState());
  return !isEmptyDraft(readDraft(id, composer ? [composer] : undefined)) || recordsOf(id).length > 0;
}
