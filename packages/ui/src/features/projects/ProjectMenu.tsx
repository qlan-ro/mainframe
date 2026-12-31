import { useRef, type ReactNode } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { workerInSentence } from '@/lib/daemon/local-target';
import { settingsPlace, useOpenProjectSettings } from './open-elsewhere';
import { workerLabel } from './placement/worker-client';
import { EyeOff, FolderOpen, Plus, Settings, Trash2, Pin } from 'lucide-react';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { isHere, type SidebarProject } from '../sessions/sidebar/sidebar-projects';
import type { ProjectGroup } from './project-tree';
import type { ProjectHeaderActions } from './ProjectHeader';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';

function SettingsItem({ project, id }: { project: SidebarProject; id: string }) {
  const openSettings = useOpenProjectSettings();
  const place = settingsPlace(project);
  const worker = place && workerLabel(place.workerId);
  const offline = place?.online === false;
  return (
    <ContextMenuItem
      data-testid={`project-settings-${id}`}
      disabledReason={offline ? `${worker} is offline` : undefined}
      onSelect={() => void openSettings(project)}
    >
      <Settings />
      <span>
        Project settings
        {worker && !offline && (
          <span className="block text-meta text-muted-foreground">Switches to {workerInSentence(worker)} first</span>
        )}
      </span>
    </ContextMenuItem>
  );
}

export function ProjectMenu({
  group,
  newBot,
  remove,
  children,
}: Pick<ProjectHeaderActions, 'newBot' | 'remove'> & { group: ProjectGroup; children: ReactNode }) {
  const { project } = group;
  const row = useRef<HTMLDivElement>(null);
  const local = getActiveDaemon().kind === 'local';

  const { setProjectPinned, setProjectsHidden } = useSidebarPrefs.getState();
  return (
    <ContextMenu>
      {/* The scroll fade finds parked names by the label's own data-slot, which the trigger would replace. */}
      <ContextMenuTrigger asChild>
        <div ref={row} data-project-trigger className="group/trigger">
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56" data-testid={`project-menu-${group.id}`}>
        {project && (
          <>
            {isHere(project) && (
              <ContextMenuItem data-testid={`project-new-bot-${group.id}`} onSelect={() => newBot(group.id)}>
                <Plus />
                New bot…
              </ContextMenuItem>
            )}
            <SettingsItem project={project} id={group.id} />
            {local && isHere(project) && (
              <ContextMenuItem
                data-testid={`project-reveal-${group.id}`}
                onSelect={() =>
                  void getHost()
                    .fs.showItemInFolder(project.path)
                    .catch(() => mfToast.error('Couldn’t reveal the project folder'))
                }
              >
                <FolderOpen />
                Reveal in Finder
              </ContextMenuItem>
            )}
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem
          data-testid={`project-pin-${group.id}`}
          onSelect={() => setProjectPinned(group.id, !group.pinned)}
        >
          <Pin />
          {group.pinned ? 'Unpin' : 'Pin'}
        </ContextMenuItem>
        {project && (
          <>
            <ContextMenuItem
              data-testid={`project-hide-${group.id}`}
              onSelect={() => setProjectsHidden([group.id], true)}
            >
              <EyeOff />
              Hide from sidebar
            </ContextMenuItem>
            {isHere(project) && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant="destructive"
                  data-testid={`project-remove-${group.id}`}
                  onSelect={() => remove(project, row.current ?? undefined)}
                >
                  <Trash2 />
                  Remove project…
                </ContextMenuItem>
              </>
            )}
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
