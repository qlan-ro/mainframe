import { useId, useRef, useState, type Ref } from 'react';
import { HOME_PATH } from '@/components/overlays/directory-picker/use-picker-tree';
import { Button } from '@/components/ui/button';
import { WindowScroll } from '@/components/ui/dialog-window';
import { FadeLabel } from '@/components/ui/fade-label';
import { KeyHints } from '../../shared/KeyHints';
import { workerLabel } from '../../projects/placement/worker-client';
import { workerInSentence } from '@/lib/daemon/local-target';
import { folderName } from '../../projects/folder-name';
import type { PickRequest } from '../use-directory-picker';
import { FolderField, isPath } from './FolderField';
import { FolderRows, rowId } from './FolderRows';
import { PathCrumbs } from './PathCrumbs';
import { PickerFrame } from './PickerFrame';
import { PickerStates } from './PickerStates';
import { useFolderPicker } from './use-folder-picker';

type Picker = ReturnType<typeof useFolderPicker>;

export function FolderPicker({ pending }: { pending: PickRequest }) {
  const picker = useFolderPicker(pending);
  const field = useRef<HTMLInputElement>(null);
  function go(path: string) {
    picker.open(path);
    field.current?.focus();
  }
  const { workerId, picked, target, atStart } = picker;
  return (
    <PickerFrame
      title={`Add a folder from ${workerInSentence(workerLabel(workerId))}`}
      action={picked.length > 1 ? `Add ${picked.length} folders` : 'Add folder'}
      missing={target ? undefined : 'Choose a folder first'}
      confirm={() => target && picker.confirm(target)}
      cancel={picker.cancel}
      dismiss={picker.dismiss}
      footer={
        <>
          {atStart && (
            <Button
              variant="ghost"
              className="-ml-2.5 shrink-0"
              data-testid="directory-picker-browse"
              onClick={() => go(HOME_PATH)}
            >
              Browse all folders…
            </Button>
          )}
          <PickerNote picker={picker} />
        </>
      }
    >
      {!atStart && <PathCrumbs path={picker.folder} home={picker.home} open={go} />}
      <Folders field={field} picker={picker} existing={pending.existing} />
    </PickerFrame>
  );
}

/** The folders picked so far, wherever they are. Until then, what the keys do. */
function PickerNote({ picker: { picked, multiple, atStart, text } }: { picker: Picker }) {
  if (multiple && picked.length)
    return (
      <FadeLabel data-testid="directory-picker-picked" className="text-meta text-muted-foreground">
        {picked.map(folderName).join(', ')}
      </FadeLabel>
    );
  if (atStart) return null;
  return (
    <KeyHints
      hints={
        text
          ? [['→', 'Open']]
          : [
              ['→', 'Open'],
              ['←', 'Back'],
            ]
      }
    />
  );
}

interface FoldersProps {
  picker: Picker;
  field: Ref<HTMLInputElement>;
  existing?: string[];
}

function Folders({ picker, field, existing }: FoldersProps) {
  const listId = useId();
  const [wanted, highlight] = useState<string>();
  const { groups, atStart, text, open, choose, picked } = picker;
  const paths = groups.flatMap(({ items }) => items.map(({ path }) => path));
  const active = wanted && paths.includes(wanted) ? wanted : paths[0];
  function move(by: number) {
    const next = paths[Math.min(paths.length - 1, Math.max(0, paths.indexOf(active ?? '') + by))];
    if (!next) return;
    highlight(next);
    document.getElementById(rowId(listId, next))?.scrollIntoView?.({ block: 'nearest' });
  }
  return (
    <>
      <FolderField
        ref={field}
        text={text}
        placeholder={atStart ? 'Search, or paste a path…' : 'Filter this folder, or paste a path…'}
        type={(next) => {
          picker.type(next);
          highlight(undefined);
        }}
        listId={listId}
        activeId={active && rowId(listId, active)}
        move={move}
        choose={() => active && choose(active)}
        enter={() => active && open(active)}
        back={picker.back}
        open={open}
      />
      <WindowScroll className="h-80" data-testid={atStart ? 'directory-picker-start' : undefined}>
        <FolderRows
          groups={groups}
          listId={listId}
          active={active}
          picked={picked}
          existing={existing}
          located={atStart}
          home={picker.home}
          onActive={highlight}
          choose={choose}
          open={open}
        />
        <PickerStates
          error={picker.error}
          loading={picker.loading}
          empty={paths.length ? undefined : emptyNote(text)}
          retry={picker.retry}
        />
      </WindowScroll>
    </>
  );
}

function emptyNote(text: string) {
  if (isPath(text)) return 'Press Enter to open this folder';
  return text ? 'No folder has this in its name' : 'No folders here';
}
