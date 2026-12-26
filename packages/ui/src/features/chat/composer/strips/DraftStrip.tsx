'use client';

import { useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { Timer } from 'lucide-react';
import { cn } from '@/lib/utils';
import { patchDraftConfig, useDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useSelectDraftProject } from '@/features/sessions/new-thread/use-select-draft-project';
import { WelcomeProjectPicker } from '@/features/sessions/new-thread/WelcomeProjectPicker';
import { RunOnPicker } from '@/features/sessions/run-on/RunOnPicker';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { DraftBranchPicker } from './DraftBranchPicker';
import { DraftFolderPicker } from './DraftFolderPicker';
import { TOP_STRIP } from './strip-chrome';

function ProjectShortcut({ open }: { open: () => void }) {
  useShortcutAction('chat.project-picker', open);
  return null;
}

/** With no project there is no branch to pick, so Temporary stands on its own. */
function TemporaryToggle({ localId, on }: { localId: string; on: boolean }) {
  return (
    <button
      type="button"
      data-testid="composer-temporary-toggle"
      aria-pressed={on}
      onClick={() => patchDraftConfig(localId, { temporary: !on })}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-body hover:bg-sidebar-accent focus-visible:focus-line',
        on ? 'bg-chrome-selected text-foreground' : 'text-muted-foreground',
      )}
    >
      <Timer className="size-4" aria-hidden />
      Temporary
    </button>
  );
}

export function DraftStrip() {
  const threadId = useSideAwareThreadId();
  const draft = useDraftConfig(threadId);
  const selectProject = useSelectDraftProject();
  const focused = useAuiState((s) => s.threads?.mainThreadId === s.threadListItem?.id);
  const [open, setOpen] = useState(false);

  return (
    <div data-testid="composer-draft-strip" className={cn(TOP_STRIP, 'gap-1 has-[[data-busy-note]]:flex-wrap')}>
      {focused && <ProjectShortcut open={() => setOpen(true)} />}
      <WelcomeProjectPicker
        projectId={draft?.projectId}
        onSelect={(id) => void selectProject(id)}
        open={open}
        onOpenChange={setOpen}
        className="h-7 rounded-lg px-2 hover:bg-sidebar-accent"
      />
      {threadId != null && <RunOnPicker threadId={threadId} />}
      {threadId != null && draft?.projectId != null && (
        <DraftFolderPicker
          key={`folder:${draft.projectId}`}
          localId={threadId}
          projectId={draft.projectId}
          draft={draft}
        />
      )}
      {threadId != null && draft?.projectId != null && (
        <DraftBranchPicker
          key={`${draft.projectId}:${draft.boundProjectPath ?? ''}`}
          localId={threadId}
          projectId={draft.projectId}
          draft={draft}
        />
      )}
      {threadId != null && draft?.projectId === null && (
        <TemporaryToggle localId={threadId} on={draft.temporary === true} />
      )}
    </div>
  );
}
