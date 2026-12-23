/** Every artifact of a project in one list: shared, private and archived. */
import { useDeferredValue, useState } from 'react';
import { FolderPlus, Files, Plus, SearchIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { useNow } from '@/lib/use-now';
import { ReadState } from '../published-artifacts/Fields';
import { FolderDialog } from '../published-artifacts/FolderDialog';
import type { useShelf } from '../published-artifacts/use-shelf';
import { type LibraryAccess, useWaitingForCloud } from './library-access';
import { PrivateSection } from './PrivateSection';
import { ArchivedSection, SharedSections } from './SharedSections';
import type { DraftEntry, useDrafts } from './use-drafts';

interface Props {
  projectId: string;
  access: LibraryAccess | null;
  shelf: ReturnType<typeof useShelf>;
  drafts: ReturnType<typeof useDrafts>;
  onOpenDraft: (entry: DraftEntry) => void;
  onOpenShared: (artifactId: string, version?: number) => void;
  onNewDraft: () => void;
  onChanged: () => void;
  onClose: () => void;
}

function ListHeader({ access, search, setSearch, onNewDraft, onChanged, onClose }: Props & SearchProps) {
  const [folder, setFolder] = useState(false);
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
      <h2 className="min-w-0 flex-1 truncate text-title font-semibold">Artifacts</h2>
      <InputGroup className="h-8 w-64 min-w-32 shrink">
        <InputGroupAddon>
          <SearchIcon className="size-3.5" aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          aria-label="Search artifacts"
          placeholder="Search artifacts…"
          data-testid="artifact-library-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </InputGroup>
      {access && (
        <Hint label="New folder">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="New folder"
            data-testid="published-new-folder"
            onClick={() => setFolder(true)}
          >
            <FolderPlus />
          </Button>
        </Hint>
      )}
      <Button size="sm" variant="outline" data-testid="artifact-library-open-capture" onClick={onNewDraft}>
        <Plus />
        New draft
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Close artifacts"
        data-testid="artifact-library-close"
        onClick={onClose}
      >
        <XIcon />
      </Button>
      {access && folder && <FolderDialog api={access.api} onChanged={onChanged} onClose={() => setFolder(false)} />}
    </header>
  );
}

interface SearchProps {
  search: string;
  setSearch: (value: string) => void;
}

function EmptyLibrary({ onNewDraft }: Pick<Props, 'onNewDraft'>) {
  return (
    <div
      data-testid="artifact-library-list-empty"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <Files className="size-7 text-muted-foreground" aria-hidden />
      <div className="space-y-1">
        <p className="text-sm font-medium">No artifacts yet</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Ask a bot to draft a document or a page, or start one from files in this project. Drafts stay private until
          you publish them.
        </p>
      </div>
      <Button size="sm" variant="outline" data-testid="artifact-library-empty-capture" onClick={onNewDraft}>
        <Plus />
        New draft
      </Button>
    </div>
  );
}

function isEmpty({ shelf, drafts }: Props) {
  const shared = shelf.value;
  return (
    !drafts.loading &&
    !drafts.error &&
    !drafts.drafts.length &&
    shared !== undefined &&
    !(shared && (shared.folders.length || shared.active.length || shared.archived.length))
  );
}

function hasMatch({ shelf, drafts }: Props, query: string) {
  const { active = [], archived = [] } = shelf.value ?? {};
  const titles = [
    ...drafts.drafts.map((d) => d.draft.title),
    ...active.map((a) => a.title),
    ...archived.map((a) => a.title),
  ];
  return titles.some((title) => title.toLowerCase().includes(query));
}

export function LibraryList(props: Props) {
  const { access, shelf, drafts, onOpenDraft, onOpenShared, onChanged } = props;
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLowerCase());
  const now = useNow();
  const waiting = useWaitingForCloud(props.projectId);
  const shared = access &&
    shelf.value && {
      api: access.api,
      members: shelf.members ?? [],
      membershipId: access.project.membershipId,
      shelf: shelf.value,
      query,
      now,
      onOpen: onOpenShared,
      onChanged,
    };
  return (
    <>
      <ListHeader {...props} search={search} setSearch={setSearch} />
      {isEmpty(props) && !waiting ? (
        <EmptyLibrary onNewDraft={props.onNewDraft} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-auto px-2 py-4">
          {waiting && (
            <p role="status" className="px-2 text-sm text-muted-foreground">
              {waiting}
            </p>
          )}
          {shared ? (
            <SharedSections {...shared} />
          ) : (
            access && (
              <div className="px-2">
                <ReadState {...shelf} />
              </div>
            )
          )}
          <PrivateSection
            drafts={drafts}
            published={shelf.value?.active ?? []}
            query={query}
            now={now}
            onOpen={onOpenDraft}
          />
          {shared && <ArchivedSection {...shared} />}
          {query && !drafts.loading && !hasMatch(props, query) && (
            <p role="status" className="px-2 text-sm text-muted-foreground">
              No artifacts match “{search.trim()}”.
            </p>
          )}
        </div>
      )}
    </>
  );
}
