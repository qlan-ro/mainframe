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
import { useSessionWorkerIds } from '../sessions/runtime/use-worker-index';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { useActiveIdentity } from '../sessions/use-active-identity';
import { useDirectoryEntries } from './bot-directory';
import { BotFaces, PLACE } from './BotFaces';
import { NewBotOnOpen } from './NewBotOnOpen';
import { useActiveWorkerId } from './placement/worker-client';
import type { SidebarBot } from './sidebar-bots';

/** A + after the faces, or a row that says what it does while no face stands beside it. */
function NewBot({ label, start }: { label?: string; start: () => void }) {
  const press = { 'data-testid': 'sidebar-new-bot', onClick: start };
  if (label)
    return (
      <SidebarMenu>
        <NavRow icon={Plus} label={label} {...press} />
      </SidebarMenu>
    );
  return (
    <Hint label="New bot" side="bottom" sideOffset={4}>
      <Button variant="ghost" className={cn(PLACE, 'text-muted-foreground')} aria-label="New bot" {...press}>
        <Plus className="size-4" />
      </Button>
    </Hint>
  );
}

/** What the + does while no face stands beside it. Undefined until it is known whether there are bots elsewhere. */
function useNewBotLabel(bots: ReadonlyMap<string, readonly SidebarBot[]>): string | undefined {
  const { projects, listed, loading } = useProjectsStore();
  const directories = useDirectoryEntries();
  const workers = useWorkerSessions((s) => s.workers);
  const known = useSessionWorkerIds().every((id) => workers[id]);
  if ([...bots.values()].some((list) => list.length)) return 'New bot';
  if (!listed) return loading ? undefined : 'New bot';
  const lists = [NO_PROJECT, ...projects.map(({ id }) => id)].map((id) => directories.get(id));
  if (lists.some((list) => !list?.data && !list?.error)) return undefined;
  return known && lists.every((list) => list?.data) ? 'Create your first bot' : 'New bot';
}

export function NoProjectBots({ bots: all }: { bots: ReadonlyMap<string, readonly SidebarBot[]> }) {
  const label = useNewBotLabel(all);
  const [project, setProject] = useState<string>();
  const { projectId = NO_PROJECT } = useActiveIdentity();
  const bots = all.get(NO_PROJECT) ?? [];
  // A project worker keeps no bots outside its project.
  const canCreate = !isWorkspace(useActiveWorkerId());
  const start = () => setProject(projectId);
  return (
    <>
      {bots.length > 0 ? (
        <div className="shrink-0 pt-2 pr-3 pl-3.5">
          <BotFaces bots={bots} label="Bots without a project">
            {canCreate && <NewBot start={start} />}
          </BotFaces>
        </div>
      ) : (
        canCreate && <div className="h-7 shrink-0 px-2">{label && <NewBot label={label} start={start} />}</div>
      )}
      {project && <NewBotOnOpen id={project} projectless close={() => setProject(undefined)} />}
    </>
  );
}
