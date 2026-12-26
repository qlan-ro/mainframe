import { useState, useRef } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { CircleOff, Pencil, Play, Power, Square, Trash2 } from 'lucide-react';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import { StateIcon } from '@/features/shared/StateWord';
import { requestConfirm } from '@/lib/confirm-bridge';
import { mfToast } from '@/lib/toast';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import type { AutomationRowVm } from './automation-row-view';
import type { AutomationEventName, AutomationTrigger } from '../contract';
import { CLOCK, formatNextRun } from '../domain/moments';
import { summarizeTrigger } from '../domain/trigger-summary';
import { AskState } from '../parts/AskState';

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

function useActions(row: AutomationRowVm) {
  const [busy, setBusy] = useState(false);
  const gateway = useAutomationsStore((s) => s.gateway);
  const enabled = useAutomationsStore((s) => s.libraries.all?.definitions.find((a) => a.id === row.id)?.enabled);
  const nav = useAutomationsNav.getState;
  const store = useAutomationsStore.getState;
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      mfToast.error('Couldn’t update the automation', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  }
  const run = () =>
    perform(async () => {
      if (row.active) {
        await gateway.cancelRun(row.active.id);
        return;
      }
      const started = await store().startRun(row.id);
      if (started) nav().openDetails(row.id, started);
    });
  const toggle = () => perform(() => store().setEnabled(row.id, !enabled));
  const remove = (anchor: HTMLElement | null) =>
    requestConfirm({
      anchor: anchor ?? undefined,
      title: 'Delete this automation?',
      name: row.name,
      body: 'This stops active runs and deletes the automation, its history and all its run sessions. You can’t undo this.',
      destructive: true,
      confirmLabel: 'Delete automation',
      pendingLabel: 'Deleting…',
      action: async () => {
        await gateway.deleteAutomation(row.id);
        store().removeDefinition(row.id);
        nav().forget(row.id);
      },
    });
  return { run, toggle, remove, busy, enabled };
}

interface RowMenuProps {
  row: AutomationRowVm;
  actions: ReturnType<typeof useActions>;
  rowRef: React.RefObject<HTMLDivElement | null>;
}
function RowMenu({ row, actions, rowRef }: RowMenuProps) {
  const id = 'automations-menu-' + row.id;
  return (
    <ContextMenuContent>
      <ContextMenuItem disabled={actions.busy} data-testid={id + '-run'} onSelect={() => void actions.run()}>
        {row.active ? <Square /> : <Play />}
        {row.active ? 'Stop' : 'Run now'}
      </ContextMenuItem>
      <ContextMenuItem
        data-testid={id + '-edit'}
        onSelect={() => useAutomationsNav.getState().openEditor({ mode: 'edit', automationId: row.id })}
      >
        <Pencil />
        Edit
      </ContextMenuItem>
      <ContextMenuItem data-testid={id + '-toggle'} onSelect={() => void actions.toggle()}>
        {actions.enabled ? <CircleOff /> : <Power />}
        {actions.enabled ? 'Turn off' : 'Turn on'}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        data-testid={id + '-delete'}
        variant="destructive"
        onSelect={() => void actions.remove(rowRef.current)}
      >
        <Trash2 />
        Delete
      </ContextMenuItem>
    </ContextMenuContent>
  );
}

function openMenu(e: React.KeyboardEvent<HTMLButtonElement>) {
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: rect.left, clientY: rect.bottom }),
    );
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
  const actions = useActions(row);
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
            onKeyDown={openMenu}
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
      <RowMenu row={row} actions={actions} rowRef={rowRef} />
    </ContextMenu>
  );
}
