import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { TextDialog } from '../projects/settings/TextDialog';
import { readGlobalMemory, writeGlobalMemory } from './my-work-storage';

export function MemoryDialog({ accountId, close }: { accountId: string | null; close: () => void }) {
  function save(text: string) {
    try {
      writeGlobalMemory(accountId, text);
    } catch {
      throw new Error('Couldn’t save memory on this Mac. Your edits are still here.');
    }
  }
  return (
    <TextDialog
      title="Memory"
      label="Across my projects"
      description="What every private chat should know about you, in all your projects. It’s kept on this Mac, and only you can read it. Clear it to forget."
      value={readGlobalMemory(accountId)}
      maxBytes={TURN_CONTEXT_LIMITS.globalMemory}
      testId="my-work-memory"
      save={save}
      close={close}
    />
  );
}
