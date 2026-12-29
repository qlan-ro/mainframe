import { useEffect, useRef, useState } from 'react';
import { SidebarHeader } from '@/components/ui/sidebar';
import { useTreeSignals } from '@/features/review/use-tree-signals';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { placeKey } from '@/lib/place-key';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { ChangedFiles } from './ChangedFiles';
import { FileSearchField } from './FileSearchField';
import { FileTreeHeader } from './FileTreeHeader';
import { FileTreeRows } from './FileTreeRows';
import { FindResults } from './FindResults';
import { lastSegment } from './file-tree-utils';
import { FileTreeMemoryRoot } from './use-file-tree-memory';
import { useFileTreeReveal, type Reveal } from './use-file-tree-reveal';
import { useFindInFiles } from './use-find-in-files';
import { useFolderListings } from './use-folder-listings';

interface FileTreeProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  changes?: WorkingChangeFile[];
  refreshChanges?: () => void;
}

const placeOf = ({ port, projectId, chatId, draftFolder }: FileTreeProps) =>
  placeKey(port, projectId, chatId, draftFolder);

export function FileTree(props: FileTreeProps) {
  const place = placeOf(props);
  const base = useActiveBasesStore(({ bases, tree }) =>
    tree && placeOf(tree) !== place ? undefined : (bases.worktreePath ?? bases.projectPath),
  );
  const root = base ? daemonScopedKey(base) : undefined;
  return (
    <FileTreeMemoryRoot value={root}>
      <FileTreeView key={JSON.stringify([root, place])} {...props} base={base} root={root} />
    </FileTreeMemoryRoot>
  );
}

function useCollapseFileTree(root: string | undefined, clearReveal: () => void) {
  const clear = useFileTreeMemory((s) => s.clear);
  const [collapseKey, setCollapseKey] = useState(0);
  const scrollReset = useRef(0);
  const collapseAll = () => {
    scrollReset.current++;
    clearReveal();
    if (root !== undefined) clear(root);
    setCollapseKey((key) => key + 1);
  };
  return { collapseAll, collapseKey, scrollReset };
}

/** The list picked last in this place. The panel goes away and comes back while the person works. */
function useFileListChoice(place: string) {
  const remember = useFileTreeMemory((s) => s.choose);
  const picked = useState(() => useFileTreeMemory.getState().choices[place]);
  const [choice] = picked;
  useEffect(() => {
    if (choice) remember(place, choice);
  }, [place, choice, remember]);
  return picked;
}

type FileTreeViewProps = FileTreeProps & { base?: string; root?: string };

function FileTreeView(props: FileTreeViewProps) {
  const { chatId, changes = [], refreshChanges, base, root } = props;
  const activeTabPath = useLayoutStore((s) => activeFileTab(s.run)?.path ?? null);
  const folders = useFolderListings(props);
  const { load, refresh } = folders;
  useEffect(() => void load('.'), [load]);
  useTreeSignals({ active: true, reading: false, chatId, refetch: refresh });
  const { reveal, clearReveal } = useFileTreeReveal(props, activeTabPath, folders.merge);
  const collapse = useCollapseFileTree(root, clearReveal);

  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const find = useFindInFiles({ ...props, query: query.trim(), folder });
  const [choice, choose] = useFileListChoice(placeOf(props));
  const [seen, setSeen] = useState<Reveal | null>(null);
  if (reveal?.asked && seen !== reveal) {
    setSeen(reveal);
    choose('all');
    setQuery('');
    setFolder(null);
  }
  const searching = query.trim() !== '';
  const changed = !folder && changes.length > 0 && choice !== 'all';
  const visible = !changed && !searching;
  const refreshAll = () => {
    refresh();
    refreshChanges?.();
  };
  return (
    <div data-testid="file-tree" className="flex min-h-0 flex-1 flex-col">
      <SidebarHeader className="gap-1 p-1.5">
        <FileSearchField
          ref={searchRef}
          query={query}
          setQuery={setQuery}
          folder={folder}
          setFolder={setFolder}
          onListKey={find.handleKeyDown}
        />
        {!searching && !folder && (
          <FileTreeHeader
            label={base ?? props.projectId}
            count={changes.length}
            changed={changed}
            choose={choose}
            refresh={refreshAll}
            collapseAll={collapse.collapseAll}
          />
        )}
      </SidebarHeader>
      {searching && <FindResults find={find} />}
      {changed && !searching && (
        <ChangedFiles files={changes} active={activeTabPath} rootName={base ? lastSegment(base) : 'Project folder'} />
      )}
      <div className={visible ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <FileTreeRows
          key={collapse.collapseKey}
          folders={folders}
          changes={changes}
          base={base}
          reveal={reveal}
          visible={visible}
          activeFilePath={activeTabPath}
          scrollReset={collapse.scrollReset}
          onFindInFolder={(path) => {
            setFolder(path);
            searchRef.current?.focus();
          }}
          onRefresh={refreshAll}
        />
      </div>
    </div>
  );
}
