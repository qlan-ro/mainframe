import { FadeLabel } from '@/components/ui/fade-label';
import { useEffect, useRef, useState } from 'react';
import { FileIcon } from 'lucide-react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { searchFiles, type FileResult } from '@/lib/api/files';
import { placeKey } from '@/lib/place-key';
export { useListNavigation } from '@/lib/ui/use-list-navigation';

/** Returns the directory portion of a relative path, or '.' for root-level files. */
export function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.';
}

export function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function FileRow({
  result,
  isActive,
  rowRef,
  onSelect,
}: {
  result: FileResult;
  isActive: boolean;
  rowRef: (el: HTMLButtonElement | null) => void;
  onSelect: (path: string) => void;
}) {
  const dir = dirOf(result.path);
  const activeClasses = isActive ? 'bg-accent text-accent-foreground' : '';
  return (
    <button
      ref={rowRef}
      type="button"
      role="option"
      aria-selected={isActive}
      data-active={isActive ? 'true' : 'false'}
      data-testid={`file-picker-row-${result.path}`}
      onClick={() => onSelect(result.path)}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-[12px] py-[8px] text-left hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:focus-line-inset ${activeClasses}`}
    >
      <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <FadeLabel className="text-sm font-medium">{result.name}</FadeLabel>
      <FadeLabel className="ml-auto max-w-1/2 text-xs text-muted-foreground">{dir}</FadeLabel>
    </button>
  );
}

interface Answer {
  /** Where these results are. */
  place: string | null;
  /** The query these results are for. */
  query: string | null;
  results: FileResult[];
  failed: boolean;
}
const NO_ANSWER: Answer = { place: null, query: null, results: [], failed: false };

/**
 * Debounced project file search. Returns [] for queries shorter than `minLength`
 * chars (default 2; Files mode passes 1 for single-keystroke search).
 */
export function useFileSearch(
  port: number,
  projectId: string | undefined,
  chatId: string | undefined,
  draftFolder: string | undefined,
  query = '',
  minLength = 2,
) {
  const debounced = useDebounce(query, 300);
  const place = placeKey(port, projectId, chatId, draftFolder);
  const [again, setAgain] = useState(0);
  const [latest, setAnswer] = useState<Answer>(NO_ANSWER);
  const reqIdRef = useRef(0);
  useEffect(() => {
    // Bumped before the length check too, so a late response cannot land.
    const reqId = ++reqIdRef.current;
    if (!projectId || debounced.trim().length < minLength) {
      setAnswer(NO_ANSWER);
      return;
    }
    searchFiles(port, projectId, debounced, folderScope(chatId, draftFolder))
      .then((results) => {
        if (reqId === reqIdRef.current) setAnswer({ place, query: debounced, results, failed: false });
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        console.warn('[use-file-search] searchFiles failed', err);
        setAnswer({ place, query: debounced, results: [], failed: true });
      });
  }, [place, port, projectId, chatId, draftFolder, debounced, minLength, again]);
  const wanted = Boolean(projectId) && query.trim().length >= minLength;
  const answer = latest.place === place ? latest : NO_ANSWER;
  const { results, failed } = answer;
  return {
    results,
    failed,
    retry: () => {
      setAnswer(NO_ANSWER);
      setAgain((count) => count + 1);
    },
    searched: answer.query !== null,
    loading: wanted && answer.query !== query,
  };
}
