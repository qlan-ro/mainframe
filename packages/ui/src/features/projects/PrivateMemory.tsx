import { useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

export function memoryKey(accountId: string | null, projectId: string) {
  return 'mf:project-memory:' + JSON.stringify([accountId, getActiveDaemon().id, projectId]);
}

export function PrivateMemory({ storageKey, close }: { storageKey: string; close: () => void }) {
  const [text, setText] = useState(() => localStorage.getItem(storageKey) ?? '');
  const [error, setError] = useState(false);
  function save() {
    try {
      if (text.trim()) localStorage.setItem(storageKey, text.trim());
      else localStorage.removeItem(storageKey);
      close();
    } catch {
      setError(true);
    }
  }
  return (
    <div className="grid gap-3 pt-2">
      <Label className="grid gap-2">
        Memory for this project
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={4000}
          className="min-h-28"
          data-testid="project-memory-input"
        />
      </Label>
      <p className="text-sm text-muted-foreground">
        Only for your private sessions on this Mac. Clear the text and save to forget it.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          Couldn’t save memory on this Mac. Your edits are still here.
        </p>
      )}
      <Button className="justify-self-end" data-testid="project-memory-save" onClick={save}>
        Save memory
      </Button>
    </div>
  );
}
