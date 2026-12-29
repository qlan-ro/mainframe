'use client';

import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { referenceId } from '../composer/draft-content/compose-message';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { ExtensionLead, RemoveTileButton } from '../composer/draft-content/DraftTile';
import { NoteCard, type NoteOpen } from '../composer/draft-content/NoteCard';
import { useNoteOn } from '../composer/draft-content/use-note-on';
import { useFileReferences, type ChosenFile } from './file-reference-store';

/** The file chosen for the next message, and who receives it. */
export function FileReferenceCard({ threadId, chosen, ...open }: { threadId: string; chosen: ChosenFile } & NoteOpen) {
  const { name } = chosen.reference;
  const id = referenceId(chosen);
  const note = useNoteOn(threadId, { on: 'reference', id, name });
  const where = `Only ${name} goes to your agent on ${workerInSentence(getActiveDaemon().label)}, with your next message. Nothing else on this Mac.`;
  return (
    <NoteCard
      testId="composer-file-reference"
      lead={<ExtensionLead name={name} />}
      title={name}
      where={where}
      preview={<p className="px-1 text-meta text-muted-foreground wrap-anywhere">{where}</p>}
      remove={
        <RemoveTileButton
          data-testid="composer-file-reference-remove"
          label={`Remove ${name}`}
          onClick={() => {
            useFileReferences.getState().clear(threadId, chosen);
            useDraftContent.getState().remove(threadId, id);
          }}
        />
      }
      {...note}
      {...open}
    />
  );
}
