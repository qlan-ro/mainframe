import { FadeLabel } from '@/components/ui/fade-label';
import { FileIcon } from 'lucide-react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { searchFiles, type FileResult } from '@/lib/api/files';
import { placeKey } from '@/lib/place-key';
import { useSearchAnswer } from './use-search-answer';
export { useListNavigation } from '@/lib/ui/use-list-navigation';

/** Returns the directory portion of a relative path, or '.' for root-level files. */
export function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '.';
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

/**
 * Debounced project file search, pictures and PDFs included. Returns [] for queries shorter than `minLength`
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
  const place = placeKey(port, projectId, chatId, draftFolder);
  const search = (text: string) =>
    searchFiles(port, projectId!, text, folderScope(chatId, draftFolder), { viewable: true });
  return useSearchAnswer(search, { place, query, minLength, enabled: Boolean(projectId) });
}
