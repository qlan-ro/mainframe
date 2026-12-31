/** The bots without a project, on every worker, once above the projects. */
import { useState } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useActiveIdentity } from '../sessions/use-active-identity';
import { BotFaces, PLACE } from './BotFaces';
import { NewBotOnOpen } from './NewBotOnOpen';
import { useActiveWorkerId } from './placement/worker-client';
import type { SidebarBot } from './sidebar-bots';

function NewBot() {
  const [project, setProject] = useState<string>();
  const { projectId = NO_PROJECT } = useActiveIdentity();
  return (
    <>
      <Hint label="New bot" side="bottom" sideOffset={4}>
        <Button
          variant="ghost"
          className={cn(PLACE, 'text-muted-foreground')}
          aria-label="New bot"
          data-testid="sidebar-new-bot"
          onClick={() => setProject(projectId)}
        >
          <Plus className="size-4" />
        </Button>
      </Hint>
      {project && <NewBotOnOpen id={project} projectless close={() => setProject(undefined)} />}
    </>
  );
}

export function NoProjectBots({ bots }: { bots: readonly SidebarBot[] }) {
  // A project worker keeps no bots outside its project.
  const canCreate = !isWorkspace(useActiveWorkerId());
  if (!canCreate && !bots.length) return null;
  return (
    <div className="shrink-0 pt-2">
      <BotFaces bots={bots} label="Bots without a project">
        {canCreate && <NewBot />}
      </BotFaces>
    </div>
  );
}
