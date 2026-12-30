import { CloudState } from '@/features/projects/settings/CloudState';
import { StateRow } from '@/features/shared/StateRow';
import { DeleteSharedProject } from '../../cloud-team/DeleteSharedProject';
import { useState } from 'react';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';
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
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const follows = useFollowsShared(project.id);
  return (
    <SettingsSection
      title="Project instructions"
      action={<span ref={setSlot} />}
      testId="project-instructions"
      description={
        access || follows
          ? 'Bots and sessions in this project follow these instructions.'
          : 'Bots here follow these from their next turn, the coordinator included. Your own sessions don’t.'
      }
    >
      {!access && follows ? (
        <p data-testid="project-instructions-followed" className="text-sm text-muted-foreground">
          Bots here follow the shared project’s instructions.
        </p>
      ) : !access ? (
        <LocalInstructions projectId={project.id} directory={directory} editSlot={slot} reload={reload} />
      ) : access.value ? (
        <>
          <TeamInstructions access={{ ...access, value: access.value }} editSlot={slot} />
          {access.value.revision === 0 && directory.projectInstructions.trim() && (
            <OwnInstructions access={access} text={directory.projectInstructions.trim()} />
          )}
        </>
      ) : (
        <CloudState failed={access.failed} what="the instructions" testId="project-instructions-load-retry" />
      )}
    </SettingsSection>
  );
}

function Unavailable({ waiting }: { waiting: Waiting }) {
  if (waiting.state === 'saved') return <SavedNotice reason={waiting.reason} savedAt={waiting.savedAt} />;
  if (waiting.state === 'loading')
    return (
      <StateRow
        state="loading"
        message="Loading what this project shares…"
        onRetry={refreshCloud}
        testId="project-instructions-loading-retry"
      />
    );
  return (
    <StateRow
      state="failed"
      message="Couldn’t load what this project shares"
      reason="Mainframe Cloud didn’t answer"
      onRetry={refreshCloud}
      testId="project-instructions-retry"
    />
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
