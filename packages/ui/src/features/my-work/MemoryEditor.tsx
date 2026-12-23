import { useState } from 'react';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { Brain } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { TextDialog } from '../projects/settings/TextDialog';
import { readGlobalMemory, writeGlobalMemory } from './my-work-storage';

export function MemoryEditor({ accountId }: { accountId: string | null }) {
  const [open, setOpen] = useState(false);
  function save(text: string) {
    try {
      writeGlobalMemory(accountId, text);
    } catch {
      throw new Error('Couldn’t save memory on this Mac. Your edits are still here.');
    }
  }
  return (
    <>
      <Hint label="Memory">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Memory"
          data-testid="my-work-memory"
          className="shrink-0 text-muted-foreground"
          onClick={() => setOpen(true)}
        >
          <Brain />
        </Button>
      </Hint>
      {open && (
        <TextDialog
          title="Memory"
          label="Across my projects"
          description="What every private chat should know about you, in all your projects. It’s kept on this Mac, and only you can read it. Clear it to forget."
          value={readGlobalMemory(accountId)}
          maxBytes={TURN_CONTEXT_LIMITS.globalMemory}
          testId="my-work-memory"
          save={save}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
