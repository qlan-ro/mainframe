import { useEffect, useState } from 'react';
import { FolderIcon } from 'lucide-react';
import { useEscapeFirst } from './use-escape-first';

interface PathCrumbInputProps {
  /** The folder that is open. The field goes back to it on Escape. */
  value: string;
  onNavigate: (path: string) => void;
}

/** The open folder's path when picking a file. Another one can be typed or pasted over it. */
export function PathCrumbInput({ value, onNavigate }: PathCrumbInputProps) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEscapeFirst(draft !== value, () => setDraft(value));

  return (
    <div className="flex shrink-0 items-center -mx-1 gap-1.5 rounded-sm px-1 py-0.5 has-[input:focus-visible]:focus-line-inset">
      <FolderIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        type="text"
        data-testid="directory-picker-path-input"
        aria-label="Folder path"
        spellCheck={false}
        autoComplete="off"
        value={draft}
        placeholder="Type or paste a path…"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && onNavigate(draft)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          onNavigate(draft);
        }}
        className="w-full bg-transparent font-mono text-xs text-muted-foreground placeholder:text-muted-foreground/70 focus:text-foreground focus:outline-none"
      />
    </div>
  );
}
