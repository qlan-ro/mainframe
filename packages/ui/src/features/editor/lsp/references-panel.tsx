/**
 * ReferencesPanel — shadcn-styled list of LSP `getReferences` results.
 *
 * Each row shows `<filename>:<line>` and the relevant code snippet.
 * Clicking a row emits an `open-file` surface intent at the reference's position.
 *
 * Rows are keyed by `<path>:<line>:<character>` — stable across re-renders.
 * `data-testid="editor-references-panel"` on the root.
 * `data-testid="editor-references-row-<path>:<line>"` on each row.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LspLocation } from '@/lib/lsp';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { fileUriToPath } from '@/lib/files/file-uri';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ReferencesPanelProps {
  /** Results from providers.getReferences. */
  locations: LspLocation[];
  /** Symbol name shown in the header (e.g. "validate"). */
  symbolName?: string;
  /** Called to close/dismiss the panel. */
  onClose?: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function basename(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? path;
}

/** Stable row key: path:line:character. */
function rowKey(loc: LspLocation): string {
  return `${fileUriToPath(loc.uri)}:${loc.range.start.line}:${loc.range.start.character}`;
}

function openLocation({ uri, range }: LspLocation): void {
  const { line, character } = range.start;
  emitSurfaceIntent({ type: 'open-file', path: fileUriToPath(uri), line, character });
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ReferencesPanel({ locations, symbolName, onClose }: ReferencesPanelProps) {
  const count = locations.length;
  const title = symbolName ? `References: ${symbolName}` : 'References';

  return (
    <div
      data-testid="editor-references-panel"
      className="flex flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs font-medium">
          {title}
          <span className="ml-1.5 text-xs text-muted-foreground">({count})</span>
        </span>
        {onClose && (
          <Button
            data-testid="editor-references-panel-close"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Close references panel"
          >
            <X aria-hidden />
          </Button>
        )}
      </div>

      {/* Location list */}
      {count === 0 ? (
        <div className="px-3 py-1">
          <StateRow state="empty" message="No references found" />
        </div>
      ) : (
        <ul className="max-h-64 overflow-y-auto" role="list">
          {locations.map((loc) => {
            const path = fileUriToPath(loc.uri);
            const line = loc.range.start.line + 1; // 1-based display
            const key = rowKey(loc);
            const testId = `editor-references-row-${path}:${loc.range.start.line}`;

            return (
              <li key={key}>
                <button
                  type="button"
                  data-testid={testId}
                  onClick={() => openLocation(loc)}
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:focus-line-inset"
                >
                  <FadeLabel tooltip={path} className="flex-1 text-xs text-foreground">
                    {basename(path)}
                  </FadeLabel>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">:{line}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
