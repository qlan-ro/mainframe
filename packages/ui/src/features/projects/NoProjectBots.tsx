/** The bots without a project, on every worker, once above the projects. */
import { useState } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useProjectsStore } from '@/store/projects';
import { NavRow } from '../sessions/NavRow';
import { useActiveIdentity } from '../sessions/use-active-identity';
import { useDirectoryEntries } from './bot-directory';
import { BotFaces, PLACE } from './BotFaces';
import { NewBotOnOpen } from './NewBotOnOpen';
import { useActiveWorkerId } from './placement/worker-client';
import type { SidebarBot } from './sidebar-bots';

/** A + after the faces, or a row that says what it does while no face stands beside it. */
function NewBot({ label }: { label?: string }) {
  const [project, setProject] = useState<string>();
  const { projectId = NO_PROJECT } = useActiveIdentity();
  const start = { 'data-testid': 'sidebar-new-bot', onClick: () => setProject(projectId) };
  return (
    <>
      {label ? (
        <SidebarMenu>
          <NavRow icon={Plus} label={label} {...start} />
        </SidebarMenu>
      ) : (
        <Hint label="New bot" side="bottom" sideOffset={4}>
          <Button variant="ghost" className={cn(PLACE, 'text-muted-foreground')} aria-label="New bot" {...start}>
            <Plus className="size-4" />
          </Button>
        </Hint>
      )}
      {project && <NewBotOnOpen id={project} projectless close={() => setProject(undefined)} />}
    </>
  );
}

/** What the + does while no face stands beside it. Undefined until it is known whether there are bots elsewhere. */
function useNewBotLabel(bots: ReadonlyMap<string, readonly SidebarBot[]>): string | undefined {
  const projects = useProjectsStore((s) => s.projects);
  const directories = useDirectoryEntries();
  if ([...bots.values()].some((list) => list.length)) return 'New bot';
  const lists = [NO_PROJECT, ...projects.map(({ id }) => id)].map((id) => directories.get(id));
  if (lists.every((list) => list?.data)) return 'Create your first bot';
  return lists.every((list) => list?.data || list?.error) ? 'New bot' : undefined;
}

export function NoProjectBots({ bots: all }: { bots: ReadonlyMap<string, readonly SidebarBot[]> }) {
  const active = useActiveWorkerId();
  const label = useNewBotLabel(all);
  const bots = all.get(NO_PROJECT) ?? [];
  // A project worker keeps no bots outside its project.
  const canCreate = !isWorkspace(active);
  if (!bots.length) {
    if (!canCreate) return null;
    return <div className="h-7 shrink-0 px-2">{label && <NewBot label={label} />}</div>;
  }
  return (
    <div className="shrink-0 pt-2 pr-3 pl-3.5">
      <BotFaces bots={bots} label="Bots without a project">
        {canCreate && <NewBot />}
      </BotFaces>
    </div>
  );
}
