import { useState } from 'react';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { Brain } from 'lucide-react';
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
import { Hint } from '@/components/ui/hint';
import { Textarea } from '@/components/ui/textarea';
import { fitsBudget, TextBudget } from '../projects/settings/TextBudget';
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

function Actions({ text, save, cancel }: { text: string; save: () => void; cancel: () => void }) {
  return (
    <DialogFooter>
      <DialogClose asChild>
        <Button size="sm" variant="outline" onClick={cancel} data-testid="my-work-memory-cancel">
          Cancel
        </Button>
      </DialogClose>
      <Button
        size="sm"
        disabled={!fitsBudget(text, TURN_CONTEXT_LIMITS.globalMemory)}
        onClick={save}
        data-testid="my-work-memory-save"
      >
        Save
      </Button>
    </DialogFooter>
  );
}

export function MemoryEditor({ accountId }: { accountId: string | null }) {
  const { open, text, failed, changeOpen, setText, save, cancel } = useMemoryEditor(accountId);

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <Hint label="Memory">
        <DialogTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Memory"
            data-testid="my-work-memory"
            className="shrink-0 text-muted-foreground"
          >
            <Brain />
          </Button>
        </DialogTrigger>
      </Hint>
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
        <TextBudget text={text} limit={TURN_CONTEXT_LIMITS.globalMemory} testId="my-work-memory-budget" />
        {failed && (
          <p role="alert" className="text-sm text-fail">
            Couldn’t save memory to this device. Try saving again.
          </p>
        )}
        <Actions text={text} save={save} cancel={cancel} />
      </DialogContent>
    </Dialog>
  );
}
