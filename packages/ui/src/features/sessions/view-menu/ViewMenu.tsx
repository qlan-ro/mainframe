/**
 * The one control for what the sidebar shows: projects, activity in folded ones,
 * session filters and order, and the way to archived and external sessions.
 *
 * The dialogs are siblings of the popover: closing it unmounts its content.
 */
import { useId, useMemo, useState } from 'react';
import { ArchiveIcon, DownloadIcon, Settings2Icon, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useSessionFilters } from '@/store/session-filters';
import { filterNames } from '../filter/sidebar-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { ArchivedSessionsDialog } from '../ArchivedSessionsDialog';
import { ImportSessionsDialog } from '../ImportSessionsDialog';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { isHere, type SidebarProject } from '../sidebar/sidebar-projects';
import { ProjectChoices } from './ProjectChoices';
import { SessionOptions, useSessionsFiltered, type TagChoices } from './SessionOptions';

function ActivitySwitch() {
  const id = useId();
  const shown = useSidebarPrefs((s) => s.activityInFolded);
  const setShown = useSidebarPrefs((s) => s.setActivityInFolded);
  return (
    <div className="flex h-8 items-center gap-2 px-2">
      <label htmlFor={id} className="flex-1 text-body">
        Activity in folded projects
      </label>
      <Switch id={id} checked={shown} data-testid="sidebar-view-activity" onCheckedChange={setShown} />
    </div>
  );
}

interface Props {
  projects: readonly SidebarProject[];
  tags: TagChoices;
}

type DialogId = 'archived' | 'import';

interface DialogRowProps {
  id: DialogId;
  icon: LucideIcon;
  label: string;
  disabled?: boolean;
  open: (id: DialogId) => void;
}

function DialogRow({ id, icon: Icon, label, disabled, open }: DialogRowProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 justify-start px-2 text-body font-normal"
      data-testid={`sessions-more-${id}`}
      disabled={disabled}
      onClick={() => open(id)}
    >
      <Icon />
      {label}
    </Button>
  );
}

function Trigger({ projects }: Pick<Props, 'projects'>) {
  const hidden = useSidebarPrefs((s) => projects.filter((p) => s.hiddenProjects.includes(p.id)).length);
  const filtered = useSessionsFiltered();
  const names = filterNames(useSessionFilters());
  const label = `View: ${projects.length - hidden} of ${projects.length} projects shown${filtered ? ', sessions filtered' : ''}`;
  // Hint wraps the trigger: inside it, the tooltip would swallow the popover's ref and onClick.
  return (
    <Hint label={filtered ? 'View · ' + names.join(', ') : 'View'}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          data-testid="sidebar-view"
          data-filtered={hidden > 0 || filtered || undefined}
          className={cn(
            'text-muted-foreground aria-expanded:text-accent-ink',
            (hidden > 0 || filtered) && 'text-accent-ink hover:text-accent-ink',
          )}
        >
          <Settings2Icon className="size-4" />
        </Button>
      </PopoverTrigger>
    </Hint>
  );
}

export function ViewMenu({ projects, tags }: Props) {
  const port = useDaemonPort();
  const grouped = useSessionFilters((s) => s.groupBy === 'project');
  const [open, setOpen] = useState(false);
  const here = useMemo(() => projects.filter(isHere), [projects]);
  const [dialog, setDialog] = useState<DialogId>();
  const openDialog = (next: DialogId) => {
    setOpen(false);
    setDialog(next);
  };
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <Trigger projects={projects} />
        <PopoverContent
          align="end"
          aria-label="View"
          data-testid="sidebar-view-menu"
          className="max-h-(--radix-popover-content-available-height) w-64 gap-1 overflow-y-auto p-1.5"
        >
          <SessionOptions {...tags} />
          <Separator />
          {projects.length > 0 && (
            <>
              <ProjectChoices projects={projects} />
              <Separator />
            </>
          )}
          {grouped && projects.length > 0 && (
            <>
              <ActivitySwitch />
              <Separator />
            </>
          )}
          <DialogRow id="archived" icon={ArchiveIcon} label="Archived sessions" open={openDialog} />
          <DialogRow
            id="import"
            icon={DownloadIcon}
            label="Import external sessions"
            disabled={here.length === 0}
            open={openDialog}
          />
        </PopoverContent>
      </Popover>
      <ArchivedSessionsDialog
        open={dialog === 'archived'}
        onOpenChange={() => setDialog(undefined)}
        port={port}
        projects={here}
      />
      <ImportSessionsDialog
        open={dialog === 'import'}
        onOpenChange={() => setDialog(undefined)}
        port={port}
        projects={here}
      />
    </>
  );
}
