/**
 * WorkspaceUrlEntry — the inline "open a URL" field (#281), shared by the workspace tab
 * strip's `+` menu and the empty-state picker.
 *
 * Inline rather than a dialog: the strip is already the anchor, and a modal for
 * one text field is heavier than the action. It only emits an intent — the
 * subscriber owns tab creation — so it reads no layout state.
 *
 * data-testid:
 *   workspace-url-entry        — the field wrapper
 *   workspace-url-entry-input  — the input
 */
import { useState } from 'react';
import { Globe } from 'lucide-react';
import { cn } from '@/lib/utils';
import { normalizePreviewUrl } from '@/features/preview/normalize-url';
import { emitSurfaceIntent } from '@/store/surface-intents';

interface WorkspaceUrlEntryProps {
  /** Target pane; omitted from the empty-state picker, which has no pane yet. */
  paneId?: string;
  /** Called once the entry is finished with — on commit, Escape, or a blur inside the window. */
  onDone: () => void;
}

export function WorkspaceUrlEntry({ paneId, onDone }: WorkspaceUrlEntryProps) {
  const [draft, setDraft] = useState('');
  const [invalid, setInvalid] = useState(false);

  function commit() {
    const url = normalizePreviewUrl(draft);
    if (!url) {
      setInvalid(true);
      return;
    }
    emitSurfaceIntent({ type: 'open-url-tab', url, paneId });
    onDone();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onDone();
    }
  }

  // The window itself lost the focus, as when switching apps: the field has it again on the way back.
  const handleBlur = () => {
    if (document.hasFocus()) onDone();
  };

  return (
    <div
      data-testid="workspace-url-entry"
      className="flex h-6 min-w-0 flex-1 items-center gap-1 rounded-md border border-border bg-card pr-1 pl-1.5 has-[input:focus-visible]:focus-line-inset"
    >
      <Globe className="size-3 shrink-0 text-muted-foreground" aria-hidden />
      <input
        data-testid="workspace-url-entry-input"
        autoFocus
        value={draft}
        spellCheck={false}
        autoComplete="off"
        aria-label="Open a URL"
        aria-invalid={invalid}
        placeholder="localhost:3000"
        onChange={(e) => {
          setDraft(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        className={cn(
          'min-w-0 flex-1 bg-transparent px-1 font-mono text-xs outline-none placeholder:text-muted-foreground',
          invalid ? 'rounded-sm text-fail ring-1 ring-fail' : 'text-foreground',
        )}
      />
    </div>
  );
}
