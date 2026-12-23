import { useEffect, type ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useProjectSettings } from '../project-settings-store';
import { ProjectSettingsPage } from './ProjectSettingsPage';

/** A bot's workspace. On Home, Project settings covers it while the conversation and its draft stay mounted. */
export function WithProjectSettings(props: { project: Project; home: boolean; children: ReactNode }) {
  const { project, home, children } = props;
  const shown = useProjectSettings((s) => home && s.projectId === project.id);
  const close = useProjectSettings((s) => s.close);
  useEffect(() => () => close(project.id), [close, project.id]);
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {shown && <ProjectSettingsPage key={project.id} project={project} />}
      <div data-testid="bot-workspace" hidden={shown} className="flex min-h-0 min-w-0 flex-1">
        {children}
      </div>
    </div>
  );
}
