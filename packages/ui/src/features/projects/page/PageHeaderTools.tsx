import { Brain } from 'lucide-react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useProjectKnowledge } from '../../cloud/project-knowledge';
import { useSharedWork } from '../../cloud/workspace';
import { MemoryEditor } from '../../my-work/MemoryEditor';
import { useActiveIdentity } from '../../sessions/use-active-identity';
import { useProjects } from '../../sessions/use-projects';
import { useBotDirectory, useDirectBot } from '../bot-directory';
import { useProjectSettings } from '../project-settings-store';
import { ProjectSettings } from '../ProjectSettings';
import { PageTabs } from './PageTabs';

function ProjectTools({ projectId, coordinator }: { projectId: string; coordinator: string }) {
  const { projects } = useProjects();
  const { data } = useBotDirectory(projectId);
  const access = useProjectKnowledge(useSharedWork(projectId));
  const open = useProjectSettings((s) => s.open);
  const project = projects.find((p) => p.id === projectId);
  if (!project || !data) return null;
  const label = `${coordinator} memory and settings`;
  return (
    <>
      <Hint label={label}>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          data-testid="project-coordinator-settings"
          className="shrink-0 text-muted-foreground"
          onClick={() => open(projectId, 'bots')}
        >
          <Brain />
        </Button>
      </Hint>
      <ProjectSettings project={project} directory={data} access={access} />
    </>
  );
}

/** The end of the header on Home and on a project's page: their tools, then Overview and Chat. */
export function PageHeaderTools() {
  const { chatId, projectId, noProject } = useActiveIdentity();
  const bot = useDirectBot(chatId);
  const accountId = useSharedWork()?.account.profile.id ?? null;
  const pageId = noProject ? MY_WORK : projectId;
  if (!bot?.coordinator || !pageId) return null;
  return (
    <>
      {pageId === MY_WORK ? (
        <MemoryEditor key={JSON.stringify(accountId)} accountId={accountId} />
      ) : (
        <ProjectTools projectId={pageId} coordinator={bot.name} />
      )}
      <PageTabs pageId={pageId} />
    </>
  );
}
