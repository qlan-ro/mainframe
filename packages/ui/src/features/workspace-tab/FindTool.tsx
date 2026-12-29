import { useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { TabTool } from './TabButtons';

interface FindFieldProps {
  testId: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** How many there are, or which one is shown. */
  found?: string;
  onStep?: (step: 1 | -1) => void;
}

/** Find in the bar: a button that becomes a field. Escape empties it and brings the button back. */
export function FindField({ testId, placeholder, value, onChange, found, onStep }: FindFieldProps) {
  const [open, setOpen] = useState(value !== '');
  if (!open)
    return <TabTool worded icon={Search} label="Find" testId={`${testId}-find`} onClick={() => setOpen(true)} />;
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <label className="flex h-6 min-w-0 items-center gap-1.5 rounded-md bg-chrome-chip px-2 text-xs has-[input:focus-visible]:focus-line-inset">
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <input
          autoFocus={value === ''}
          type="text"
          aria-label={placeholder}
          data-testid={`${testId}-find-field`}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onStep?.(event.shiftKey ? -1 : 1);
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            onChange('');
            setOpen(false);
          }}
          className="w-28 min-w-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
        />
        {value && found && (
          <span role="status" className="shrink-0 text-muted-foreground tabular-nums">
            {found}
          </span>
        )}
      </label>
      {onStep && value && (
        <>
          <TabTool
            icon={ChevronUp}
            label="Previous match"
            testId={`${testId}-find-previous`}
            onClick={() => onStep(-1)}
          />
          <TabTool icon={ChevronDown} label="Next match" testId={`${testId}-find-next`} onClick={() => onStep(1)} />
        </>
      )}
    </div>
  );
}
