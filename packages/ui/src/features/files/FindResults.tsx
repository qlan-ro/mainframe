import type { SearchContentResult } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { lastSegment } from './file-tree-utils';
import { dirOf } from './use-file-search';
import type { FindInFiles } from './use-find-in-files';

const ROW = 'h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal data-[active=true]:bg-chrome-selected';
/** How much of a line may stand before the match and still leave it in view. */
const LEAD = 16;

/** The line without its indent, cut at the front when the match would be out of view. */
export function excerpt({ text, column }: SearchContentResult): string {
  const indent = text.length - text.trimStart().length;
  const before = column - 1 - indent;
  return before > LEAD ? `…${text.slice(column - 1 - LEAD / 2)}` : text.slice(Math.min(indent, column - 1));
}

/** `within` is the folder the search is limited to, which its own files don't repeat. */
function FileName({ path, within }: { path: string; within: string | null }) {
  const folder = dirOf(path);
  return (
    <>
      <FadeLabel>{lastSegment(path)}</FadeLabel>
      {folder !== '.' && folder !== within && (
        <FadeLabel className="max-w-1/2 text-xs text-muted-foreground">{folder}</FadeLabel>
      )}
    </>
  );
}

/** Says why there is nothing to show, or nothing more yet. */
function FindState({ find: { query, names, text, files, tooMany, lines } }: { find: FindInFiles }) {
  const failed = names.failed ? names : text.failed ? text : null;
  if (names.loading || text.loading)
    return (
      <StateRow
        state="loading"
        message="Searching…"
        testId="files-search-retry"
        onRetry={names.loading ? names.retry : text.retry}
      />
    );
  if (failed)
    return (
      <StateRow
        state="failed"
        message={names.failed ? 'Couldn’t search the files' : 'Couldn’t search the text'}
        reason="The worker didn’t answer"
        onRetry={failed.retry}
        testId="files-search-retry"
        wrap
      />
    );
  if (tooMany) return <StateRow state="empty" message="Too many files match. Type more of the name." wrap />;
  if (files.length || lines.length) return null;
  return (
    <StateRow
      state="empty"
      message={query.length < 2 ? 'No file has this in its name' : 'No file has this in its name or its text'}
      wrap
    />
  );
}

function TextHits({ find }: { find: FindInFiles }) {
  const { files, lines, openAt, activeIndex, rowRefs } = find;
  if (!lines.length) return null;
  return (
    <section aria-label="In the text">
      <h3 className="px-1.5 pt-3 pb-1 text-xs font-medium text-muted-foreground">In the text</h3>
      {lines.map((hit, line) => {
        const index = files.length + line;
        return (
          <div key={`${hit.file}:${hit.line}`}>
            {lines[line - 1]?.file !== hit.file && (
              <div className="flex h-7 items-center gap-1.5 px-1.5 text-small text-ink-secondary">
                <FileName path={hit.file} within={find.folder} />
              </div>
            )}
            <Button
              ref={(row) => {
                rowRefs.current[index] = row;
              }}
              data-active={index === activeIndex}
              variant="ghost"
              data-testid={`files-line-${hit.file}:${hit.line}`}
              aria-label={`${lastSegment(hit.file)}, line ${hit.line}: ${hit.text.trim()}`}
              className={`${ROW} gap-2 font-mono text-xs`}
              onClick={() => openAt(index)}
            >
              <span className="min-w-6 shrink-0 text-right text-muted-foreground tabular-nums">{hit.line}</span>
              <FadeLabel tooltip={hit.text.trim()}>{excerpt(hit)}</FadeLabel>
            </Button>
          </div>
        );
      })}
    </section>
  );
}

export function FindResults({ find }: { find: FindInFiles }) {
  const { files, openAt, activeIndex, rowRefs } = find;
  return (
    <div data-testid="files-results" className="min-h-0 overflow-auto px-1.5 pb-2">
      {files.map(({ path }, index) => (
        <Button
          key={path}
          ref={(row) => {
            rowRefs.current[index] = row;
          }}
          data-active={index === activeIndex}
          variant="ghost"
          data-testid={`files-match-${path}`}
          className={ROW}
          onClick={() => openAt(index)}
        >
          <FileName path={path} within={find.folder} />
        </Button>
      ))}
      <TextHits find={find} />
      <div className="px-1.5">
        <FindState find={find} />
      </div>
    </div>
  );
}
