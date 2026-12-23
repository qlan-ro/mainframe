import { useEffect, type ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { useProjectSettings } from '../project-settings-store';

export const ProjectSettingsPage = loadOnOpen(
  () => import('./ProjectSettingsPage').then((m) => m.ProjectSettingsPage),
  ({ project }) => useProjectSettings.getState().close(project.id),
);

/** A bot's workspace. On Home, Project settings covers it while the conversation and its draft stay mounted. */
export function WithProjectSettings(props: { project: Project; home: boolean; children: ReactNode }) {
  const { project, home, children } = props;
  const close = useProjectSettings((s) => s.close);
  const asked = useProjectSettings((s) => home && s.projectId === project.id);
  // The conversation stays until the page can take its place.
  const shown = ProjectSettingsPage.useReady(asked, () => close(project.id)) && asked;
  usePreload(ProjectSettingsPage);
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
