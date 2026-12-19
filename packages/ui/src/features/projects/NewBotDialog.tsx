import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { addSpecialist } from './bot-directory';
import { createOnWorker } from './placement/open-placed';
import { defaultWorkerOf, usePlacement } from './placement/placement-store';
import { useWorkerChoices, WorkerSelect } from './placement/WorkerSelect';
import { useActiveWorkerId } from './placement/worker-client';
import { useProjectsStore } from '@/store/projects';

/** Starts on the default personal worker while it is paired, otherwise here. */
function useRunsOn() {
  const activeId = useActiveWorkerId();
  const choices = useWorkerChoices();
  const preferred = usePlacement(defaultWorkerOf);
  const [picked, setPicked] = useState<string>();
  const worker = picked ?? (choices.some((c) => c.id === preferred) ? preferred : activeId);
  return { here: activeId, choices, worker, setWorker: setPicked };
}

export function NewBotDialog({ id, close }: { id: string; close: () => void }) {
  const adapters = useAdapters().filter((a) => a.installed);
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const [adapter, setAdapter] = useState(() =>
    resolveDefaultAdapterId(adapters.find((a) => a.id === preferred)?.id, adapters),
  );
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const port = useDaemonPort();
  const runsOn = useRunsOn();
  const projectName = useProjectsStore((s) => s.projects.find((p) => p.id === id)?.name ?? 'this project');
  const valid = !!name.trim() && adapters.some((a) => a.id === adapter);
  async function create() {
    const input = { name: name.trim(), instructions: instructions.trim(), adapterId: adapter };
    if (runsOn.worker === runsOn.here) return !!(await addSpecialist(port, id, input));
    const origin = { workerId: runsOn.here, projectId: id };
    return !!(await createOnWorker(runsOn.worker, origin, projectName, input));
  }
  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!(await create())) return setBusy(false);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create bot.');
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
          <DialogDescription>Only you can use this bot in this project.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Label className="grid gap-2">
            Name
            <Input autoFocus data-testid="bot-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <Label className="grid gap-2">
            Instructions
            <Textarea
              data-testid="bot-instructions"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </Label>
          <Select value={adapter} onValueChange={setAdapter} disabled={!adapters.length}>
            <SelectTrigger aria-label="Provider" data-testid="bot-provider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {adapters.map((a) => (
                <SelectItem data-testid={`bot-provider-${a.id}`} key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <WorkerSelect
            label="Runs on"
            testId="bot-worker"
            choices={runsOn.choices}
            value={runsOn.worker}
            onChange={(workerId) => workerId && runsOn.setWorker(workerId)}
          />
          <p className="text-meta text-muted-foreground">Its conversations and memory stay on that worker.</p>
          {!adapters.length && <p role="status">Install a provider to create a bot.</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button data-testid="bot-cancel" type="button" variant="secondary" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button data-testid="bot-create" type="submit" disabled={!valid || busy}>
              {busy ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
