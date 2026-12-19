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
  const valid = !!name.trim() && adapters.some((a) => a.id === adapter);
  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await addSpecialist(port, id, { name: name.trim(), instructions: instructions.trim(), adapterId: adapter });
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
