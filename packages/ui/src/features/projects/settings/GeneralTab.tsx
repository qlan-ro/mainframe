import { useId } from 'react';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { TeamInstructions } from '../../cloud/TeamInstructions';
import type { useProjectKnowledge } from '../../cloud/project-knowledge';
import { refreshCloud } from '../../cloud/workspace';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { LocalInstructions } from '../LocalInstructions';
import { ProjectFolders } from './ProjectFolders';
import { ProjectKnowledge } from './ProjectKnowledge';

interface Props {
  project: Project;
  directory: BotDirectory;
  access: ReturnType<typeof useProjectKnowledge>;
  /** The project is shared, and Cloud hasn't answered yet or couldn't be reached. */
  waiting?: 'loading' | 'failed';
  reload: () => void;
}

function Instructions({ project, directory, access, reload }: Props) {
  const titleId = useId();
  return (
    <SettingsSection
      title="Project instructions"
      titleId={titleId}
      testId="project-instructions"
      description="How every bot in this project works, the coordinator included."
    >
      {!access ? (
        <LocalInstructions projectId={project.id} directory={directory} labelledBy={titleId} reload={reload} />
      ) : access.value ? (
        <TeamInstructions access={{ ...access, value: access.value }} labelledBy={titleId} />
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {access.failed
            ? 'Couldn’t load the instructions. They’ll appear when the project reconnects.'
            : 'Loading instructions…'}
        </p>
      )}
    </SettingsSection>
  );
}

export function GeneralTab(props: Props) {
  const { project, access, waiting } = props;
  return (
    <>
      {waiting ? (
        <SettingsSection title="Project instructions and knowledge" testId="project-instructions-waiting">
          {waiting === 'loading' ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading what this project shares…
            </p>
          ) : (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-fail">
              Couldn’t reach Mainframe Cloud, which keeps these for everyone in the project.
              <Button
                size="xs"
                variant="outline"
                data-testid="project-instructions-retry"
                onClick={() => void refreshCloud()}
              >
                Retry
              </Button>
            </p>
          )}
        </SettingsSection>
      ) : (
        <>
          <Instructions {...props} />
          <ProjectKnowledge projectId={project.id} access={access} />
        </>
      )}
      <ProjectFolders project={project} />
    </>
  );
}
