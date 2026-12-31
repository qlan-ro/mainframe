import { useRef } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { Play, Square } from 'lucide-react';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { StateIcon } from '@/features/shared/StateWord';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import type { AutomationRowVm } from './automation-row-view';
import type { AutomationEventName, AutomationTrigger } from '../contract';
import { CLOCK, formatNextRun } from '../domain/moments';
import { summarizeTrigger } from '../domain/trigger-summary';
import { AskState } from '../parts/AskState';
import { AutomationMenu, openMenuByKey, useAutomationActions } from './AutomationMenu';

const EVENTS: Record<AutomationEventName, string> = {
  'session.finished': 'After a session',
  'automation.finished': 'After another',
  'automation.failed': 'When another fails',
};

/** What starts an automation that has no next run, in the few words a row has room for. */
const startsBy = (trigger: AutomationTrigger) =>
  trigger.kind === 'event' ? EVENTS[trigger.event] : summarizeTrigger(trigger, CLOCK).replace(' at ', ' ');

function Status({ row }: { row: AutomationRowVm }) {
  const now = useNow(row.status === 'scheduled');
  switch (row.status) {
    case 'needs-you':
      return <AskState chatId={row.agentId} icon />;
    case 'running':
      return <StateIcon state="working" />;
    case 'failed':
      return <StateIcon state="failed" />;
    case 'disabled':
    case 'idle':
      return row.trigger && startsBy(row.trigger);
    case 'scheduled':
      return formatNextRun(row.nextRunAt!, now);
  }
}

interface RowProps {
  row: AutomationRowVm;
  project?: string;
  selected: boolean;
  /** Its runs stand below it, and the picked one is highlighted in its place. */
  showsRuns?: boolean;
  onOpen: () => void;
}

export function AutomationSidebarRow({ row, project, selected, showsRuns, onOpen }: RowProps) {
  const actions = useAutomationActions(row, { opensRun: true });
  const rowRef = useRef<HTMLDivElement>(null);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={rowRef}
          className={cn(
            'group relative flex h-7 items-center gap-2 rounded-md px-2',
            selected && !showsRuns ? 'bg-chrome-selected' : 'hover:bg-sidebar-accent',
            row.status === 'disabled' && 'text-muted-foreground',
          )}
        >
          <button
            type="button"
            aria-pressed={selected}
            aria-describedby={'automation-status-' + row.id}
            onClick={onOpen}
            data-testid={'automations-sidebar-row-' + row.id}
            onKeyDown={openMenuByKey}
            className="flex min-w-0 flex-1 text-left text-body outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:focus-line-inset"
          >
            <FadeLabel className="flex-1">
              {row.name}
              {project && (
                <span
                  className="ml-1 text-meta text-muted-foreground"
                  data-testid={'automations-sidebar-row-project-' + row.id}
                >
                  {project}
                </span>
              )}
            </FadeLabel>
          </button>
          <Button
            size="icon-xs"
            variant="ghost"
            className="relative z-10 hidden shrink-0 text-muted-foreground group-focus-within:inline-flex group-hover:inline-flex aria-busy:inline-flex [@media(hover:none)]:inline-flex"
            busy={actions.busy}
            aria-label={row.active ? 'Stop' : 'Run now'}
            data-testid={'automations-quick-' + row.id}
            onClick={(e) => {
              if (e.detail < 2) void actions.run();
            }}
          >
            {row.active ? <Square /> : <Play />}
          </Button>
          <span
            id={'automation-status-' + row.id}
            data-testid="automations-sidebar-row-status"
            data-status={row.status}
            className="-mr-3 max-w-1/2 shrink-0 overflow-hidden mask-r-from-[calc(100%-0.75rem)] pr-3 text-meta whitespace-nowrap text-muted-foreground tabular-nums"
          >
            <Status row={row} />
          </span>
        </div>
      </ContextMenuTrigger>
      <AutomationMenu row={row} actions={actions} anchor={rowRef} />
    </ContextMenu>
  );
}
