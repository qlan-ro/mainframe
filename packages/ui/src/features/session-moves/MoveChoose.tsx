import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { DestinationClient, MoveDestination } from './destinations';
import { useDestinationOptions, useMoveDestinations } from './use-destinations';
import type { MoveChoice } from './use-move-dialog';

interface MoveChooseProps {
  localId: string;
  sourceAdapterId?: string;
  client?: DestinationClient;
  connect: (dest: MoveDestination) => Promise<void>;
  review: (choice: MoveChoice) => Promise<void>;
  cancel: () => void;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Picker(props: {
  id: string;
  value?: string;
  placeholder: string;
  disabled?: boolean;
  items: { value: string; label: string; detail?: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select value={props.value ?? ''} onValueChange={props.onChange} disabled={props.disabled}>
      <SelectTrigger id={props.id} data-testid={props.id} className="w-full min-w-0">
        <SelectValue placeholder={props.placeholder} />
      </SelectTrigger>
      <SelectContent>
        {props.items.map((item) => (
          <SelectItem key={item.value} value={item.value} data-testid={`${props.id}-${item.value}`}>
            <span className="truncate">{item.label}</span>
            {item.detail && <span className="truncate font-mono text-muted-foreground">{item.detail}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function MoveChoose({ localId, sourceAdapterId, client, connect, review, cancel }: MoveChooseProps) {
  const destinations = useMoveDestinations(localId);
  const { options, failed } = useDestinationOptions(client, localId);
  const [workerId, setWorkerId] = useState(client?.id);
  const [picked, setProject] = useState<string>();
  const [chosenAdapter, setAdapter] = useState<string>();
  const [busy, setBusy] = useState(false);
  const projectId = picked ?? (options?.projects.some((p) => p.id === options.bound) ? options.bound : undefined);
  const fallback = options?.adapters.some((a) => a.id === sourceAdapterId) ? sourceAdapterId : undefined;
  const adapterId = chosenAdapter ?? fallback;
  const ready = !!client && client.id === workerId && !!options && !!projectId && !!adapterId;
  function choose(id: string) {
    const dest = destinations.find((d) => d.id === id);
    if (!dest) return;
    setWorkerId(id);
    setProject(undefined);
    setAdapter(undefined);
    void connect(dest);
  }
  async function submit() {
    if (!ready) return;
    setBusy(true);
    await review({ projectId, adapterId });
    setBusy(false);
  }
  return (
    <>
      <div className="flex min-w-0 flex-col gap-4">
        <Field id="session-move-worker" label="Destination">
          <Picker
            id="session-move-worker"
            value={workerId}
            placeholder={destinations.length ? 'Choose a worker' : 'Connect another worker first'}
            disabled={!destinations.length}
            items={destinations.map((d) => ({ value: d.id, label: d.label }))}
            onChange={choose}
          />
        </Field>
        {failed && (
          <p role="alert" className="text-sm text-fail">
            {failed}
          </p>
        )}
        <Field id="session-move-project" label="Project there">
          <Picker
            id="session-move-project"
            value={projectId}
            placeholder={options && !options.projects.length ? 'No projects on this worker' : 'Choose a project'}
            disabled={!options?.projects.length}
            items={(options?.projects ?? []).map((p) => ({ value: p.id, label: p.name, detail: p.path }))}
            onChange={setProject}
          />
        </Field>
        <Field id="session-move-provider" label="Provider">
          <Picker
            id="session-move-provider"
            value={adapterId}
            placeholder="Choose a provider"
            disabled={!options?.adapters.length}
            items={(options?.adapters ?? []).map((a) => ({ value: a.id, label: a.name }))}
            onChange={setAdapter}
          />
        </Field>
        {client && (
          <p className="text-xs text-muted-foreground">Replies use the account signed in on {client.label}.</p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel} data-testid="session-move-cancel">
          Cancel
        </Button>
        <Button disabled={!ready || busy} onClick={() => void submit()} data-testid="session-move-review">
          {busy ? 'Reviewing…' : 'Review'}
        </Button>
      </DialogFooter>
    </>
  );
}
