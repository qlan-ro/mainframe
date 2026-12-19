import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { readGlobalMemory, writeGlobalMemory } from './my-work-storage';

const unsavedMemory = new Map<string | null, string>();

function useMemoryEditor(accountId: string | null) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(() => unsavedMemory.has(accountId));

  function changeOpen(nextOpen: boolean) {
    if (nextOpen) setText(unsavedMemory.get(accountId) ?? readGlobalMemory(accountId));
    setOpen(nextOpen);
  }

  function save() {
    try {
      writeGlobalMemory(accountId, text);
      unsavedMemory.delete(accountId);
      setFailed(false);
      setOpen(false);
    } catch {
      unsavedMemory.set(accountId, text);
      setFailed(true);
    }
  }

  function cancel() {
    unsavedMemory.delete(accountId);
    setFailed(false);
  }

  return { open, text, failed, changeOpen, setText, save, cancel };
}

export function MemoryEditor({ accountId }: { accountId: string | null }) {
  const { open, text, failed, changeOpen, setText, save, cancel } = useMemoryEditor(accountId);

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="outline" data-testid="my-work-memory">
          Memory
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Private memory</DialogTitle>
          <DialogDescription>
            Preferences for your personal assistant. Stored on this device. Clear the field and save to forget them.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Global preferences"
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          data-testid="my-work-memory-text"
        />
        {failed && (
          <p role="alert" className="text-sm text-fail">
            Couldn’t save memory to this device. Try saving again.
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button size="sm" variant="outline" onClick={cancel} data-testid="my-work-memory-cancel">
              Cancel
            </Button>
          </DialogClose>
          <Button size="sm" onClick={save} data-testid="my-work-memory-save">
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
