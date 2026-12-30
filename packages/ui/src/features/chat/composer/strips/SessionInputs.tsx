'use client';

/**
 * The additional folders a session reads beside its working folder (J40), as
 * fixed when it was created. A missing one is marked: the next send is refused
 * until it is back on this worker.
 */
import { FolderPlus } from 'lucide-react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { BOTTOM_STRIP_BUTTON } from './strip-chrome';

export function SessionInputs({ chat }: { chat: Pick<Chat, 'inputFolders' | 'missingInputFolders'> | null }) {
  const inputs = chat?.inputFolders ?? [];
  if (inputs.length === 0) return null;
  const missing = new Set(chat?.missingInputFolders ?? []);
  const lines = inputs.map((folder) => (missing.has(folder) ? `${folder} (missing on this worker)` : folder));
  return (
    <ComposerHint
      label={
        <span className="flex flex-col font-mono">
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      }
    >
      <span
        role="note"
        tabIndex={0}
        data-testid="composer-input-folders"
        data-missing={missing.size > 0 || undefined}
        aria-label={`Also uses: ${lines.join(', ')}`}
        className={cn(BOTTOM_STRIP_BUTTON, 'hover:bg-transparent', missing.size > 0 && 'text-warning')}
      >
        <FolderPlus className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>+{inputs.length}</span>
      </span>
    </ComposerHint>
  );
}
