import { Hint } from '@/components/ui/hint';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { FileListChoice } from '@/store/file-tree-memory';
import { FileTreeRowMenu } from './FileTreeRowMenu';
import { lastSegment } from './file-tree-utils';

const FILTER =
  'h-7 flex-none rounded-md! px-2.5 text-xs text-muted-foreground data-[state=on]:bg-chrome-chip data-[state=on]:text-foreground';

/** Changed or All files. Its right-click menu is the one of the whole folder. */
export function FileTreeHeader({
  label,
  refresh,
  collapseAll,
  count,
  changed,
  choose,
}: {
  label: string;
  refresh: () => void;
  collapseAll: () => void;
  count: number;
  changed: boolean;
  choose: (choice: FileListChoice) => void;
}) {
  return (
    <FileTreeRowMenu
      entry={{ name: '.', path: '.', type: 'directory' }}
      fullPath={label}
      onCollapseAll={collapseAll}
      onRefresh={refresh}
    >
      <div data-testid="file-tree-root">
        <Hint label={lastSegment(label)}>
          <ToggleGroup
            type="single"
            size="sm"
            className="gap-1 pl-1"
            value={changed ? 'changes' : 'all'}
            onValueChange={(v) => {
              if (v === 'changes' || v === 'all') choose(v);
            }}
            aria-label={`Files of ${lastSegment(label)}`}
          >
            <ToggleGroupItem className={FILTER} value="changes" disabled={!count} data-testid="files-changed">
              Changed {count}
            </ToggleGroupItem>
            <ToggleGroupItem className={FILTER} value="all" data-testid="files-all">
              All files
            </ToggleGroupItem>
          </ToggleGroup>
        </Hint>
      </div>
    </FileTreeRowMenu>
  );
}
