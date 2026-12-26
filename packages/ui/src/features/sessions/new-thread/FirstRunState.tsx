import { ProviderSetup } from './ProviderSetup';
import { useRef, useEffect, useState } from 'react';
import { cloudConfigured } from '@/features/cloud/account';
import { JoinProject } from '@/features/cloud/JoinProject';
import { CreateProjectDialog } from '@/features/projects/CreateProjectDialog';
import { Button } from '@/components/ui/button';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useDraftConfig } from '../runtime/draft-config';
import { useSelectDraftProject } from './use-select-draft-project';

export function FirstRunState() {
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const selectProject = useSelectDraftProject();
  const draft = useDraftConfig(useSideAwareThreadId());
  const started = useRef(false);
  useEffect(() => {
    if (draft || started.current) return;
    started.current = true;
    void selectProject(null);
  }, [draft, selectProject]);
  return (
    <div data-testid="sessions-firstrun" className="flex min-h-full flex-col justify-end gap-2 pb-3">
      <h1 className="px-2 text-lg font-semibold">What’s next?</h1>
      <p className="px-2 text-sm text-muted-foreground">Without a project, the agent has no repository.</p>
      <ProviderSetup />
      <Button
        variant="ghost"
        data-testid="sessions-firstrun-add-project"
        onClick={() => setCreating(true)}
        aria-label="Create project…"
        className="h-auto flex-col items-start"
      >
        Create project…
        <span className="text-xs text-muted-foreground">Work with your code and keep related sessions together.</span>
      </Button>
      {cloudConfigured() && (
        <Button
          variant="ghost"
          data-testid="sessions-firstrun-join"
          onClick={() => setJoining(true)}
          aria-label="Join with a link…"
          className="h-auto flex-col items-start"
        >
          Join with a link…
          <span className="text-xs text-muted-foreground">Open a project someone shared with you.</span>
        </Button>
      )}
      {creating && <CreateProjectDialog close={() => setCreating(false)} />}
      {joining && <JoinProject close={() => setJoining(false)} />}
    </div>
  );
}
