import type { KeyboardEvent, Ref } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';

interface Props {
  ref: Ref<HTMLInputElement>;
  query: string;
  setQuery: (query: string) => void;
  /** The one folder the search looks in, or null for all. */
  folder: string | null;
  setFolder: (folder: string | null) => void;
  /** Moves through the results and opens one. */
  onListKey: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/** One field for the names of files and the text inside them. */
export function FileSearchField({ ref, query, setQuery, folder, setFolder, onListKey }: Props) {
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && (query || folder)) {
      event.preventDefault();
      if (query) setQuery('');
      else setFolder(null);
    } else if (query.trim()) onListKey(event);
  }
  return (
    <>
      <MenuSearchField>
        <MenuSearchInput
          ref={ref}
          type="search"
          aria-label={folder ? `Search names and text in ${folder}` : 'Search names and text'}
          data-testid="files-find"
          placeholder="Search names and text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </MenuSearchField>
      {folder && (
        <div
          data-testid="files-find-folder"
          className="flex h-7 items-center gap-1 pl-1.5 text-xs text-muted-foreground"
        >
          <FadeLabel className="flex-1">Only in {folder}</FadeLabel>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Search everywhere"
            data-testid="files-find-everywhere"
            onClick={() => setFolder(null)}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}
    </>
  );
}
