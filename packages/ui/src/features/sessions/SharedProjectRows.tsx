/** Cloud projects this person belongs to that no worker here has yet. Opening one links it to a new local project. */
import { useState } from 'react';
import { Cloud, Loader2 } from 'lucide-react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { mfToast } from '@/lib/toast';
import { useCloudView } from '../cloud/view';
import { openSharedHome } from '../cloud/workspace';
import { useOpenBot } from '../projects/bot-directory';
import { useDaemonPort } from './runtime/daemon-port-context';
import type { SidebarProject } from './sidebar/sidebar-projects';

function useLink() {
  const view = useCloudView();
  const port = useDaemonPort();
  const openHome = useOpenBot();
  const [linking, setLinking] = useState<string>();
  async function link(project: CloudProject) {
    if (view.state !== 'live' || linking) return;
    setLinking(project.id);
    try {
      const id = await openSharedHome(view.account, project, port);
      if (id) await openHome(id);
    } catch (error) {
      mfToast.error(`Couldn’t open ${project.name}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setLinking(undefined);
    }
  }
  return { link, linking, live: view.state === 'live', known: 'known' in view ? view.known.projects : [] };
}

export function SharedProjectRows({ projects }: { projects: readonly SidebarProject[] }) {
  const { link, linking, live, known } = useLink();
  const unlinked = live ? known.filter((project) => !projects.some((p) => p.cloud === project.id)) : [];
  if (unlinked.length === 0) return null;
  return (
    <SidebarMenu className="gap-0 px-2 pb-1">
      {unlinked.map((project) => (
        <SidebarMenuItem key={project.id}>
          <Hint label={`Set up ${project.name} on this worker`}>
            <SidebarMenuButton
              className="h-auto min-h-7.5 px-2 py-1 text-body font-medium text-muted-foreground"
              data-testid={`shared-project-${project.id}`}
              disabled={linking !== undefined}
              onClick={() => void link(project)}
            >
              {linking === project.id ? (
                <Loader2 className="size-4.5! animate-spin motion-reduce:animate-none" />
              ) : (
                <Cloud className="size-4.5!" />
              )}
              <FadeLabel className="flex-1">{project.name}</FadeLabel>
              <span className="shrink-0 text-meta font-normal">Not set up here</span>
            </SidebarMenuButton>
          </Hint>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
