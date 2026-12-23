import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { FadeLabel } from '@/components/ui/fade-label';
import { useShownProjects } from '@/features/sessions/sidebar/use-shown-projects';
import { useProjects } from '@/features/sessions/use-projects';
import { ConversationTitleButton } from './ConversationTitleButton';
import type { ConversationTitle } from './use-conversation-title';

const useSlot = create<{ slot: HTMLElement | null }>(() => ({ slot: null }));
const setSlot = (slot: HTMLElement | null) => useSlot.setState({ slot });

/** The window header's room for what has the main column in place of the open session. */
export function GuestHeaderSlot() {
  return <div ref={setSlot} className="flex min-w-0 flex-1 items-center gap-1" />;
}

interface GuestHeaderProps extends Pick<ConversationTitle, 'kind' | 'name'> {
  projectId: string;
  /** For a project the active worker doesn't have. */
  projectName?: string;
  /** Whose it is and what the reader may do. */
  note?: string;
  /** Its state and actions. */
  children?: ReactNode;
}

/** Names a teammate's session, a shared bot or a session on an offline worker in the window header, from wherever its view is mounted. */
export function GuestHeader({ kind, name, projectId, projectName, note, children }: GuestHeaderProps) {
  const slot = useSlot((s) => s.slot);
  const listed = useShownProjects(useProjects().projects).find((project) => project.id === projectId)?.name;
  if (!slot) return null;
  return createPortal(
    <>
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <ConversationTitleButton title={{ kind, name, projectName: projectName ?? listed }} />
        {note && (
          <FadeLabel
            tooltipDelay={600}
            data-testid="chat-header-note"
            className="flex-1 text-meta text-muted-foreground"
          >
            {note}
          </FadeLabel>
        )}
      </div>
      {children}
    </>,
    slot,
  );
}
