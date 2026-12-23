'use client';

import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { DraftTile, ExtensionLead, RemoveTileButton } from '../composer/draft-content/DraftTile';
import { useFileReferences } from './file-reference-store';

/** The file chosen for the next message, and who receives it. */
export function FileReferenceTile() {
  const threadId = useActiveThreadId();
  const chosen = useFileReferences((s) => (threadId ? s.byThread[threadId] : undefined));
  if (!threadId || !chosen) return null;
  const { name } = chosen.reference;
  const worker = getActiveDaemon().label;
  return (
    <DraftTile
      testId="composer-file-reference"
      lead={<ExtensionLead name={name} />}
      title={name}
      detail={`Next message · ${worker}`}
      full={`Only ${name} goes to your agent on ${workerInSentence(worker)}, with your next message. Nothing else on this Mac.`}
      remove={
        <RemoveTileButton
          data-testid="composer-file-reference-remove"
          label={`Remove ${name}`}
          onClick={() => useFileReferences.getState().clear(threadId, chosen)}
        />
      }
    />
  );
}
