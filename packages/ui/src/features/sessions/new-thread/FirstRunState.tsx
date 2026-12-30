import { FadeLabel } from '@/components/ui/fade-label';
import { ProviderSetup } from './ProviderSetup';
import { useRef, useEffect, useState } from 'react';
import { FolderPlus, Users, type LucideIcon } from 'lucide-react';
import { cloudConfigured } from '@/features/cloud/account';
import { JoinProject } from '@/features/cloud/JoinProject';
import { CreateProjectOnOpen } from '@/features/projects/CreateProjectOnOpen';
import { usePreload } from '@/lib/load-on-open';
import { useSideAwareThreadId } from '@/features/side-chat/side-chat-scope';
import { useDraftConfig } from '../runtime/draft-config';
import { useSelectDraftProject } from './use-select-draft-project';
import { WELCOME_NOTE, WELCOME_ROW, WelcomeGroup, WelcomeHead, WelcomeMark } from './welcome-parts';

interface WayInProps {
  icon: LucideIcon;
  label: string;
  note: string;
  testId: string;
  onClick: () => void;
}

function WayIn({ icon: Icon, label, note, testId, onClick }: WayInProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      aria-description={note}
      onClick={onClick}
      className={WELCOME_ROW}
    >
      <WelcomeMark>
        <Icon />
      </WelcomeMark>
      <span className="flex-1 shrink-0">{label}</span>
      <FadeLabel className={WELCOME_NOTE}>{note}</FadeLabel>
    </button>
  );
}

export function FirstRunState() {
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const selectProject = useSelectDraftProject();
  const draft = useDraftConfig(useSideAwareThreadId());
  const started = useRef(false);
  usePreload(CreateProjectOnOpen);
  useEffect(() => {
    if (draft || started.current) return;
    started.current = true;
    void selectProject(null);
  }, [draft, selectProject]);
  return (
    <div data-testid="sessions-firstrun" className="flex min-h-full flex-col justify-end">
      <div className="flex flex-col gap-[22px] -mx-4 pb-2">
        <WelcomeHead>
          {draft?.temporary
            ? 'No project: a temporary session without a repository, deleted when closed'
            : 'No project: the agent works without a repository'}
        </WelcomeHead>
        <ProviderSetup />
        <WelcomeGroup label="Or work in a project" testId="sessions-firstrun-projects">
          <WayIn
            icon={FolderPlus}
            label="Create project…"
            note="For work on your code"
            testId="sessions-firstrun-add-project"
            onClick={() => setCreating(true)}
          />
          {cloudConfigured() && (
            <WayIn
              icon={Users}
              label="Join with a link…"
              note="Someone shared a project with you"
              testId="sessions-firstrun-join"
              onClick={() => setJoining(true)}
            />
          )}
        </WelcomeGroup>
      </div>
      {creating && <CreateProjectOnOpen close={() => setCreating(false)} />}
      {joining && <JoinProject close={() => setJoining(false)} />}
    </div>
  );
}
