import type { AssistantClient, ThreadComposerRuntime } from '@assistant-ui/react';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { hasUnsent } from '@/features/chat/composer/unsent/unsent-store';
import { chosenFileFor } from '@/features/chat/file-reference/file-reference-store';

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

/** Whether a new session holds anything the user would miss: text, files, quotes, captures or a message that did not go out. */
export function draftHasContent(threads: AssistantClient['threads'], id: string): boolean {
  const composer = withComposer(threads, id, (runtime) => runtime.getState());
  const composition = useComposerSegments.getState().byThread[id];
  return (
    /\S/.test(composer?.text ?? '') ||
    (composer?.attachments.length ?? 0) > 0 ||
    composition?.liveQuote != null ||
    (composition?.committed.length ?? 0) > 0 ||
    draftItemsOf(id).length > 0 ||
    chosenFileFor(id) != null ||
    hasUnsent(id)
  );
}
