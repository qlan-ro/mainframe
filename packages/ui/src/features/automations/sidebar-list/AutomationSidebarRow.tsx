import { useState, useRef } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button, RowActions } from '@/components/ui/button';
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from '@/components/ui/context-menu';
import { StateIcon } from '@/features/shared/StateWord';
import { requestConfirm } from '@/lib/confirm-bridge';
import { mfToast } from '@/lib/toast';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import type { AutomationRowVm } from './automation-row-view';
import { formatNextRun } from '../domain/moments';
import { AskState } from '../parts/AskState';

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
      return 'Off';
    case 'idle':
      return null;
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
        {row.active ? 'Stop' : 'Run now'}
      </ContextMenuItem>
      <ContextMenuItem
        data-testid={id + '-edit'}
        onSelect={() => useAutomationsNav.getState().openEditor({ mode: 'edit', automationId: row.id })}
      >
        Edit
      </ContextMenuItem>
      <ContextMenuItem data-testid={id + '-toggle'} onSelect={() => void actions.toggle()}>
        {actions.enabled ? 'Turn off' : 'Turn on'}
      </ContextMenuItem>
      <ContextMenuItem
        data-testid={id + '-delete'}
        variant="destructive"
        onSelect={() => void actions.remove(rowRef.current)}
      >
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
function RowLabel({ row, project }: { row: AutomationRowVm; project?: string }) {
  return (
    <>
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
      <span
        data-testid="automations-sidebar-row-status"
        data-status={row.status}
        className="shrink-0 text-meta text-muted-foreground tabular-nums group-hover:hidden group-focus-within:hidden"
      >
        <Status row={row} />
      </span>
    </>
  );
}
interface RowProps {
  row: AutomationRowVm;
  project?: string;
  selected: boolean;
  onOpen: () => void;
}
export function AutomationSidebarRow({ row, project, selected, onOpen }: RowProps) {
  const actions = useActions(row);
  const rowRef = useRef<HTMLDivElement>(null);
  return (
    <ContextMenu>
      <div ref={rowRef} className="group relative flex items-center">
        <ContextMenuTrigger asChild>
          <button
            type="button"
            aria-pressed={selected}
            onClick={onOpen}
            data-testid={'automations-sidebar-row-' + row.id}
            onKeyDown={openMenu}
            className={cn(
              'flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-body focus-visible:focus-line-inset group-hover:pr-20 group-focus-within:pr-20',
              selected ? 'bg-chrome-selected' : 'hover:bg-sidebar-accent',
              row.status === 'disabled' && 'text-muted-foreground',
            )}
          >
            <RowLabel row={row} project={project} />
          </button>
        </ContextMenuTrigger>
        <RowActions className="absolute right-1">
          <Button
            size="xs"
            variant="ghost"
            busy={actions.busy}
            data-testid={'automations-quick-' + row.id}
            onClick={(e) => {
              if (e.detail < 2) void actions.run();
            }}
          >
            {row.active ? 'Stop' : 'Run now'}
          </Button>
        </RowActions>
      </div>
      <RowMenu row={row} actions={actions} rowRef={rowRef} />
    </ContextMenu>
  );
}
