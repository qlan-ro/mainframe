import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAuiState } from '@assistant-ui/react';
import { useSharedWork } from '../cloud/workspace';
import { useChatExtrasSelector } from '../chat/runtime/chat-extras';
import { isKnowledgeCommand } from './knowledge-command';

function Audience() {
  const id = useChatExtrasSelector((x) =>
    x?.state.chatConfig?.noProject ? undefined : x?.state.chatConfig?.projectId,
  );
  const work = useSharedWork(id);
  let label = 'Open a project chat to save this note.';
  if (id) {
    if (work && !work.snapshot) label = 'Waiting for project access…';
    else
      label = work?.project
        ? 'Send saves the note for everyone in ' + work.project.name + '.'
        : getActiveDaemon().kind === 'local'
          ? 'Send saves the note on this Mac only.'
          : 'Open the local project on its worker to save this note.';
  }
  return (
    <p role="status" data-testid="knowledge-audience" className="mb-2 text-sm text-muted-foreground">
      {label}
    </p>
  );
}

export function KnowledgeAudience() {
  const active = useAuiState((s) => isKnowledgeCommand(s.composer?.text ?? ''));
  return active ? <Audience /> : null;
}
