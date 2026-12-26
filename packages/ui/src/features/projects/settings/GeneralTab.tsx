import { DeleteSharedProject } from '../../cloud-team/DeleteSharedProject';
import { useId } from 'react';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { TeamInstructions } from '../../cloud/TeamInstructions';
import type { useProjectKnowledge } from '../../cloud/project-knowledge';
import { SavedNotice } from '../../cloud/SavedNotice';
import { refreshCloud } from '../../cloud/workspace';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { LocalInstructions } from '../LocalInstructions';
import { useFollowsShared } from '../shared-copy';
import { OwnInstructions } from './OwnInstructions';
import { ProjectFolders, RuleFiles } from './ProjectFolders';
import { ProjectKnowledge } from './ProjectKnowledge';
import type { Waiting } from './use-waiting';

interface Props {
  project: Project;
  directory: BotDirectory;
  access: ReturnType<typeof useProjectKnowledge>;
  waiting?: Waiting;
  reload: () => void;
}

function Instructions({ project, directory, access, reload }: Props) {
  const titleId = useId();
  const follows = useFollowsShared(project.id);
  return (
    <SettingsSection
      title="Project instructions"
      titleId={titleId}
      testId="project-instructions"
      description={
        access || follows
          ? 'Bots and sessions in this project follow these instructions.'
          : 'Only bots follow these instructions, including the coordinator.'
      }
    >
      {!access && follows ? (
        <p data-testid="project-instructions-followed" className="text-sm text-muted-foreground">
          Bots here follow the shared project’s instructions.
        </p>
      ) : !access ? (
        <LocalInstructions projectId={project.id} directory={directory} labelledBy={titleId} reload={reload} />
      ) : access.value ? (
        <>
          <TeamInstructions access={{ ...access, value: access.value }} labelledBy={titleId} />
          {access.value.revision === 0 && directory.projectInstructions.trim() && (
            <OwnInstructions access={access} text={directory.projectInstructions.trim()} />
          )}
        </>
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

function Unavailable({ waiting }: { waiting: Waiting }) {
  if (waiting.state === 'saved') return <SavedNotice reason={waiting.reason} savedAt={waiting.savedAt} />;
  if (waiting.state === 'loading')
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading what this project shares…
      </p>
    );
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-fail">
      Couldn’t reach Mainframe Cloud, which keeps these for everyone in the project.
      <Button size="xs" variant="outline" data-testid="project-instructions-retry" onClick={() => void refreshCloud()}>
        Retry
      </Button>
    </p>
  );
}

export function GeneralTab(props: Props) {
  const { project, access, waiting } = props;
  return (
    <>
      <ProjectFolders project={project} access={access} waiting={!!waiting} />
      {waiting ? (
        <SettingsSection title="Project instructions and knowledge" testId="project-instructions-waiting">
          <Unavailable waiting={waiting} />
        </SettingsSection>
      ) : (
        <>
          <Instructions {...props} />
          <RuleFiles project={project} />
          <ProjectKnowledge projectId={project.id} access={access} />
        </>
      )}
      <DeleteSharedProject localId={project.id} />
    </>
  );
}
