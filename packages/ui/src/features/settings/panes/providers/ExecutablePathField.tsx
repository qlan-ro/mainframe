import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { Input } from '@/components/ui/input';
import { SettingRow } from '../shared/SettingRow';

interface ExecutablePathFieldProps {
  ref?: Ref<HTMLInputElement>;
  adapterId: string;
  label: string;
  /** Nothing was found on PATH. */
  absent?: boolean;
  saved: string;
  error: string | undefined;
  /** Called on blur, not per keystroke; `''` clears the path. */
  onCommit: (path: string) => void;
}

export function ExecutablePathField({
  ref,
  adapterId,
  label,
  absent,
  saved,
  error,
  onCommit,
}: ExecutablePathFieldProps) {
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
    <SettingRow
      label="Program path"
      htmlFor={id}
      description={absent ? 'Only if it is installed somewhere unusual.' : 'Leave it empty to use the one on PATH.'}
      descriptionId={id + '-help'}
      error={error}
    >
      <Input
        ref={ref}
        id={id}
        aria-describedby={id + '-help'}
        data-testid={`settings-${adapterId}-executable-path-input`}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={handleBlur}
        placeholder={label.toLowerCase()}
        className="h-8 w-72 max-w-full"
      />
    </SettingRow>
  );
}
