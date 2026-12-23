import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import type { WorkerChoice } from '@/features/projects/placement/WorkerSelect';
import { KeyField, keyFailure } from '@/features/voice/KeyField';
import { KEY_LIFETIME, saveVoiceKey } from '@/features/voice/voice-client';
import { workerFailure } from './use-voice-keys';

interface Props {
  worker: WorkerChoice;
  saved: () => void;
  close: () => void;
}

/** Gives one worker a key, in place of any it has. A key can't be read back. */
export function KeyDialog({ worker, saved, close }: Props) {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveVoiceKey(key, worker.id);
      saved();
      close();
    } catch (failure) {
      setError(workerFailure(failure, worker) ?? keyFailure(failure));
      setSaving(false);
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent data-testid="voice-key-dialog" className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>Voice key for {worker.label}</DialogTitle>
            <DialogDescription>It is only used for voice, and Mainframe never shows it again.</DialogDescription>
          </DialogHeader>
          <KeyField
            value={key}
            change={setKey}
            help={worker.id === LOCAL_WORKER ? KEY_LIFETIME.here : KEY_LIFETIME.there(worker.label)}
            error={error}
          />
          <DialogFooter>
            <Button type="button" variant="outline" data-testid="voice-key-cancel" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" data-testid="voice-key-save" disabled={saving || !key.trim()}>
              Save key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
