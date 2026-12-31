/** What the right-click menu of an automation does, in the sidebar and on its card in a chat. */
import { useState, type KeyboardEvent, type RefObject } from 'react';
import { CircleOff, Pencil, Play, Power, Square, Trash2 } from 'lucide-react';
import { ContextMenuContent, ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { requestConfirm } from '@/lib/confirm-bridge';
import { mfToast } from '@/lib/toast';
import { useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import type { AutomationRowVm } from './automation-row-view';

export const DELETE_WARNING =
  'This stops active runs and deletes the automation, its history and all its run sessions. You can’t undo this.';

interface Options {
  /** Whether it is on, where the library that knows it isn't loaded. */
  enabled?: boolean;
  /** A run started from here shows in Automations. */
  opensRun?: boolean;
  /** After a change went through. */
  onChanged?: () => void;
}

export function useAutomationActions(row: AutomationRowVm, { enabled: known, opensRun, onChanged }: Options = {}) {
  const [busy, setBusy] = useState(false);
  const gateway = useAutomationsStore((s) => s.gateway);
  const listed = useAutomationsStore((s) => s.libraries.all?.definitions.find((a) => a.id === row.id)?.enabled);
  const enabled = listed ?? known;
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
      if (started && opensRun) nav().openDetails(row.id, started);
    });
  const toggle = () =>
    perform(async () => {
      await store().setEnabled(row.id, !enabled);
      onChanged?.();
    });
  const remove = (anchor: HTMLElement | null) =>
    requestConfirm({
      anchor: anchor ?? undefined,
      title: 'Delete this automation?',
      name: row.name,
      body: DELETE_WARNING,
      destructive: true,
      confirmLabel: 'Delete automation',
      pendingLabel: 'Deleting…',
      action: async () => {
        await gateway.deleteAutomation(row.id);
        store().removeDefinition(row.id);
        nav().forget(row.id);
        onChanged?.();
      },
    });
  return { run, toggle, remove, busy, enabled };
}

/** The menu key and Shift F10 open the menu of the row they are pressed on. */
export function openMenuByKey(e: KeyboardEvent<HTMLButtonElement>) {
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: rect.left, clientY: rect.bottom }),
    );
  }
}

function edit(automationId: string) {
  const { openHost, openEditor } = useAutomationsNav.getState();
  openHost();
  openEditor({ mode: 'edit', automationId });
}

interface AutomationMenuProps {
  row: AutomationRowVm;
  actions: ReturnType<typeof useAutomationActions>;
  /** What the delete question stands by. */
  anchor: RefObject<HTMLElement | null>;
}

export function AutomationMenu({ row, actions, anchor }: AutomationMenuProps) {
  const id = 'automations-menu-' + row.id;
  return (
    <ContextMenuContent>
      <ContextMenuItem disabled={actions.busy} data-testid={id + '-run'} onSelect={() => void actions.run()}>
        {row.active ? <Square /> : <Play />}
        {row.active ? 'Stop' : 'Run now'}
      </ContextMenuItem>
      <ContextMenuItem data-testid={id + '-edit'} onSelect={() => edit(row.id)}>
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
        onSelect={() => void actions.remove(anchor.current)}
      >
        <Trash2 />
        Delete
      </ContextMenuItem>
    </ContextMenuContent>
  );
}
