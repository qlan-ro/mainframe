/**
 * The private drafts a turn saved: one row each under its reply, so the way to a draft stays when its steps fold.
 * The phone has no library, so there a draft opens to read, and the row says where to edit it.
 */
import { useState, type ReactElement, type ReactNode } from 'react';
import { AppWindow } from 'lucide-react';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { loadOnOpen } from '@/lib/load-on-open';
import type { TurnDraft } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { useOwnChatState } from '../../runtime/own-chat-state';
import { BodyNote } from '../../tools/bodies/Surface';
import { isTouchTranscript } from '../../transcript-density';
import { RowDisclosure } from './RowDisclosure';
import { useTurnSelector } from './turn-context';

/** Not preloaded: only the phone opens it. */
const DraftReader = loadOnOpen(
  () => import('@/features/artifact-library/DraftReader').then((m) => m.DraftReader),
  ({ close }) => close(),
);

/** Opens a draft in the chat's own project, so a result can only open a draft of the project it belongs to. */
export function useOpenDraft(draft: TurnDraft | null, testId: string): { press?: ReactElement; opened: ReactNode } {
  const projectId = useOwnChatState((state) => state.chatConfig?.projectId);
  const [open, setOpen] = useState(false);
  if (!draft || !projectId) return { opened: null };
  const at = { title: draft.title, projectId, draftId: draft.id, close: () => setOpen(false) };
  function show() {
    if (isTouchTranscript()) setOpen(true);
    else
      emitSurfaceIntent({
        type: 'open-artifact-tab',
        target: { projectId: at.projectId, draftId: at.draftId },
        title: at.title,
      });
  }
  return {
    press: <button type="button" data-testid={testId} aria-label={`Open ${draft.title}`} onClick={show} />,
    opened: open && <DraftReader {...at} />,
  };
}

function SavedDraft({ draft }: { draft: TurnDraft }) {
  const { press, opened } = useOpenDraft(draft, `saved-draft-open-${draft.id}`);
  if (!press) return null;
  return (
    <>
      <RowDisclosure
        rowKey={`saved-draft:${draft.id}`}
        testId={`saved-draft-${draft.id}`}
        name={`Open ${draft.title}`}
        icon={<AppWindow />}
        verb="Open"
        target={draft.title}
        press={press}
      />
      {isTouchTranscript() && <BodyNote>Edit or publish it in Mainframe on your computer.</BodyNote>}
      {opened}
    </>
  );
}

export function SavedDrafts({ turnKey }: { turnKey: string }) {
  const drafts = useTurnSelector(({ model }) => model.turns.get(turnKey)?.drafts, undefined);
  if (!drafts) return null;
  return (
    <div className="flex flex-col gap-1 pt-2">
      {drafts.map((draft) => (
        <SavedDraft key={draft.id} draft={draft} />
      ))}
    </div>
  );
}
