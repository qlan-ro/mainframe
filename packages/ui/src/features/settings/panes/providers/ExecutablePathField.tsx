import { useEffect, useId, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SaveError } from '../shared/SaveError';

interface ExecutablePathFieldProps {
  adapterId: string;
  label: string;
  saved: string;
  error: string | undefined;
  /** Called on blur, not per keystroke; `''` clears the path. */
  onCommit: (path: string) => void;
}

export function ExecutablePathField({ adapterId, label, saved, error, onCommit }: ExecutablePathFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(saved);
  const lastSaved = useRef(saved);

  // Follow a value stored elsewhere, or put back after a failed save, but keep newer typing.
  useEffect(() => {
    const previous = lastSaved.current;
    lastSaved.current = saved;
    setDraft((current) => (current.trim() === previous ? saved : current));
  }, [saved]);

  function handleBlur() {
    const path = draft.trim();
    if (path !== saved) onCommit(path);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        Executable path
      </Label>
      <Input
        id={id}
        data-testid={`settings-${adapterId}-executable-path-input`}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleBlur}
        placeholder={label.toLowerCase()}
        className="h-8"
      />
      <p className="text-xs text-muted-foreground">Leave it empty to use the one on PATH.</p>
      <SaveError message={error} />
    </div>
  );
}
