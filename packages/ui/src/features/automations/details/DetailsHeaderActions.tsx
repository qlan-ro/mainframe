import { useRef, useState } from 'react';
import { Pencil, Play, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { Switch } from '@/components/ui/switch';
import { mfToast } from '@/lib/toast';
import { requestConfirm } from '@/lib/confirm-bridge';
import { useProjects } from '@/features/sessions/use-projects';
import type { AutomationRunSummary, AutomationSummary } from '../contract';
import { useAutomationsNav } from '../data/use-automations-nav';
import { selectRunById, useAutomationsStore } from '../data/use-automations-store';

function errorMessage(err: unknown): string | undefined {
  return err instanceof Error ? err.message : undefined;
}

export interface DetailsHeaderActionsProps {
  automation: AutomationSummary;
  run?: AutomationRunSummary;
}

function useActions(automation: AutomationSummary) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const patchDefinition = useAutomationsStore((s) => s.patchDefinition);
  const patchRun = useAutomationsStore((s) => s.patchRun);

  const selectRun = useAutomationsNav((s) => s.selectRun);
  const { projects } = useProjects();
  const [toggling, setToggling] = useState(false);
  const [running, setRunning] = useState(false);

  const projectName =
    automation.projectId == null
      ? 'All projects'
      : (projects.find((p) => p.id === automation.projectId)?.name ?? automation.projectId);

  async function handleToggle(next: boolean): Promise<void> {
    if (toggling) return;
    setToggling(true);
    try {
      patchDefinition(await gateway.setEnabled(automation.id, next));
    } catch (err) {
      mfToast.error('Could not update the automation', { description: errorMessage(err) });
    } finally {
      setToggling(false);
    }
  }

  async function handleRun(): Promise<void> {
    if (running) return;
    setRunning(true);
    try {
      const run = await gateway.startRun(automation.id);
      // Its own updates can land first, and this answer would undo a later status.
      if (!selectRunById(run.id)(useAutomationsStore.getState())) patchRun(run);
      selectRun(run.id);
    } catch (err) {
      mfToast.error('Could not start the run', { description: errorMessage(err) });
    } finally {
      setRunning(false);
    }
  }

  return { running, toggling, projectName, handleRun, handleToggle };
}

function useDelete(automation: AutomationSummary) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const removeDefinition = useAutomationsStore((s) => s.removeDefinition);
  const forget = useAutomationsNav((s) => s.forget);
  const [deleting, setDeleting] = useState(false);
  async function handleDelete(): Promise<void> {
    if (deleting) return;
    const confirmed = await requestConfirm({
      title: `Delete "${automation.name}"?`,
      body: 'This stops active runs and deletes the automation, its run history, run chats and delegated chats. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
      testid: 'automations-delete-confirm',
    });
    if (!confirmed) return;
    setDeleting(true);
    try {
      await gateway.deleteAutomation(automation.id);
      removeDefinition(automation.id);
      forget(automation.id);
    } catch (err) {
      mfToast.error('Could not delete the automation', { description: errorMessage(err) });
    } finally {
      setDeleting(false);
    }
  }

  return { deleting, handleDelete };
}
export function DetailsHeaderActions({ automation, run }: DetailsHeaderActionsProps) {
  const { running, toggling, projectName, handleRun, handleToggle } = useActions(automation);

  const started = useRef(-Infinity);
  return (
    <>
      <span
        data-testid="automations-details-project"
        className="inline-flex h-[20px] shrink-0 items-center rounded-full @max-xl/automations:hidden bg-muted px-[8px] text-xs text-muted-foreground"
      >
        {projectName}
      </span>
      {run && (run.status === 'running' || run.status === 'waiting') ? (
        <Stop key={run.id} id={run.id} started={started} />
      ) : (
        <Button
          variant="outline"
          data-testid="automations-details-run"
          busy={running}
          onClick={(e) => {
            started.current = e.timeStamp;
            void handleRun();
          }}
        >
          <Play size={14} className="text-accent-ink" fill="currentColor" aria-hidden />
          Run now
        </Button>
      )}
      <EditActions automation={automation} />
      <Switch
        aria-label="Enabled"
        data-testid="automations-details-toggle"
        checked={automation.enabled}
        disabled={toggling}
        onCheckedChange={(next) => void handleToggle(next)}
      />
    </>
  );
}

export function Stop({ id, started }: { id: string; started?: React.RefObject<number> }) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const patchRun = useAutomationsStore((s) => s.patchRun);
  const [busy, setBusy] = useState(false);
  async function stop() {
    if (busy) return;
    setBusy(true);
    try {
      await gateway.cancelRun(id);
      patchRun(await gateway.getRun(id));
    } catch (e) {
      mfToast.error('Couldn’t stop the run', { description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button
      variant="outline"
      busy={busy}
      data-testid="automations-run-cancel"
      onClick={(event) => {
        if (!event.detail || (event.detail === 1 && (!started || event.timeStamp - started.current > 500))) void stop();
      }}
    >
      <Square data-icon="inline-start" className="size-3 fill-current text-crit" aria-hidden />
      Stop
    </Button>
  );
}
function EditActions({ automation }: { automation: AutomationSummary }) {
  const { deleting, handleDelete } = useDelete(automation);
  const openEditor = useAutomationsNav((s) => s.openEditor);
  return (
    <>
      <Hint label="Edit">
        <button
          type="button"
          aria-label="Edit"
          data-testid="automations-details-edit"
          onClick={() => openEditor({ mode: 'edit', automationId: automation.id })}
          className="flex size-[28px] shrink-0 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-accent"
        >
          <Pencil size={14} aria-hidden />
        </button>
      </Hint>
      <Hint label="Delete">
        <button
          type="button"
          aria-label="Delete"
          data-testid="automations-details-delete"
          disabled={deleting}
          onClick={() => void handleDelete()}
          className="flex size-[28px] shrink-0 items-center justify-center rounded-[6px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-45"
        >
          <Trash2 size={14} aria-hidden />
        </button>
      </Hint>
    </>
  );
}
