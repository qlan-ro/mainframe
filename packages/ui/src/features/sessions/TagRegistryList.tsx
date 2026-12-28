/** The registry rows, one of which may be an input renaming its tag. */
import { requestConfirm } from '@/lib/confirm-bridge';
import type { Tag } from '@qlan-ro/mainframe-types';
import { CommandGroup } from '@/components/ui/command';
import { TagRegistryRow } from './TagRegistryRow';
import type { TagMutations } from './use-tag-mutations';

/** The one tag being renamed or recolored in place. */
export interface TagEdit {
  kind: 'rename' | 'recolor';
  tag: string;
}

interface TagRegistryListProps {
  tags: Tag[];
  /** Tags already on the session this popover was opened from. */
  applied: Set<string>;
  mutations: TagMutations;
  edit: TagEdit | null;
  onEdit: (edit: TagEdit | null) => void;
}

export function TagRegistryList({ tags, applied, mutations, edit, onEdit }: TagRegistryListProps) {
  return (
    <CommandGroup>
      {tags.map((tag) => (
        <TagRegistryRow
          key={tag.name}
          tag={tag}
          checked={applied.has(tag.name)}
          renaming={edit?.kind === 'rename' && edit.tag === tag.name}
          onToggle={() => void mutations.toggle(tag.name)}
          onStartRename={() => onEdit({ kind: 'rename', tag: tag.name })}
          onRecolor={() => onEdit({ kind: 'recolor', tag: tag.name })}
          onDelete={(anchor) =>
            void requestConfirm({
              title: 'Delete this tag?',
              name: tag.name,
              body: 'It goes from every session. You can’t undo this.',
              confirmLabel: 'Delete tag',
              pendingLabel: 'Deleting…',
              destructive: true,
              anchor,
              testid: 'sessions-tag-delete-confirm',
              action: () => mutations.remove(tag.name),
            })
          }
          onCommitRename={(to) => {
            onEdit(null);
            if (to.length > 0) void mutations.rename(tag.name, to);
          }}
        />
      ))}
    </CommandGroup>
  );
}
