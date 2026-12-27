/**
 * Inline rename input, in place of the row title.
 *
 * Focus survives a re-sort: it holds its own ref and focuses in a layout effect
 * on every render, so a list update mid-rename cannot steal the caret.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface SessionRowRenameProps {
  initialTitle: string;
  onCommit: (title: string) => void;
  onCancel: () => void;
  className?: string;
}

export function SessionRowRename({ initialTitle, onCommit, onCancel, className }: SessionRowRenameProps) {
  const [value, setValue] = useState(initialTitle);
  const ref = useRef<HTMLInputElement>(null);

  // Select the title once, on the first focus; later renders must not reset the caret.
  const selected = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el == null) return;
    el.focus();
    if (!selected.current) {
      el.select();
      selected.current = true;
    }
  });

  function commit() {
    const trimmed = value.trim();
    if (trimmed === '' || trimmed === initialTitle) onCancel();
    else onCommit(trimmed);
  }

  return (
    <input
      ref={ref}
      data-testid="sessions-rename-input"
      className={cn(
        'h-4.5 w-full min-w-0 rounded-sm border border-input bg-background px-1.5 text-xs text-foreground focus-line-inset',
        className,
      )}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
