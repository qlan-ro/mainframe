import type { AssistantClient } from '@assistant-ui/react';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { hasUnsent } from '@/features/chat/composer/unsent/unsent-store';

/** `aui.composer` is the shown chat's, and is empty for a moment during a switch: this reads the thread's own. */
function composerOf(threads: AssistantClient['threads'], id: string) {
  try {
    return threads.__internal_getAssistantRuntime?.()?.threads.getById(id).composer.getState();
  } catch (error) {
    console.warn('[sessions] could not read the composer of a draft', error);
    return undefined;
  }
}

/** Whether a new session holds anything the user would miss: text, files, quotes, captures or a message that did not go out. */
export function draftHasContent(threads: AssistantClient['threads'], id: string): boolean {
  const composer = composerOf(threads, id);
  const composition = useComposerSegments.getState().byThread[id];
  return (
    /\S/.test(composer?.text ?? '') ||
    (composer?.attachments.length ?? 0) > 0 ||
    composition?.liveQuote != null ||
    (composition?.committed.length ?? 0) > 0 ||
    draftItemsOf(id).length > 0 ||
    hasUnsent(id)
  );
}
