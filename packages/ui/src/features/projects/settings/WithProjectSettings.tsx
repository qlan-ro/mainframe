import { useEffect, type ReactNode } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { BotDirectory, Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { loadOnOpen, usePreload } from '@/lib/load-on-open';
import { useProjectSettings } from '../project-settings-store';

export const ProjectSettingsPage = loadOnOpen(
  () => import('./ProjectSettingsPage').then((m) => m.ProjectSettingsPage),
  ({ project }) => useProjectSettings.getState().close(project.id),
);

const ProjectlessBotPage = loadOnOpen(
  () => import('./ProjectlessBotPage').then((m) => m.ProjectlessBotPage),
  () => useProjectSettings.getState().close(NO_PROJECT),
);

type Loaded = Pick<typeof ProjectSettingsPage, 'useReady'>;

/** Whether the settings of `id` are asked for and can take the conversation's place. */
function useShown(id: string, page: Loaded) {
  const close = useProjectSettings((s) => s.close);
  const asked = useProjectSettings((s) => s.projectId === id);
  const shown = page.useReady(asked, () => close(id)) && asked;
  useEffect(() => () => close(id), [close, id]);
  return shown;
}

/** The settings cover the conversation, which stays mounted with its draft. */
function Covered({ page, children }: { page: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {page}
      <div data-testid="bot-workspace" hidden={!!page} className="flex min-h-0 min-w-0 flex-1">
        {children}
      </div>
    </div>
  );
}

/** A bot's workspace, with its project's settings behind it. */
export function WithProjectSettings({ project, children }: { project: Project; children: ReactNode }) {
  const shown = useShown(project.id, ProjectSettingsPage);
  usePreload(ProjectSettingsPage);
  return <Covered page={shown && <ProjectSettingsPage key={project.id} project={project} />}>{children}</Covered>;
}

/** The workspace of a bot without a project, with its own settings behind it. */
export function WithBotSettings(props: { bot: ProjectBot; directory: BotDirectory; children: ReactNode }) {
  const { bot, directory, children } = props;
  const shown = useShown(NO_PROJECT, ProjectlessBotPage);
  usePreload(ProjectlessBotPage);
  return (
    <Covered page={shown && <ProjectlessBotPage key={bot.id} bot={bot} directory={directory} />}>{children}</Covered>
  );
}
