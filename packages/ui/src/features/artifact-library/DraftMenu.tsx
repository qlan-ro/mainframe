import { deleteWithUndo } from '../undo-delete/delete-with-undo';
import { SaveArtifactFile, type ArtifactFile } from './SaveArtifactFile';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { DraftSource } from './draft-source';

interface Props {
  source: DraftSource;
  draft: ArtifactDraftSummary;
  /** Leaves the draft's own page. A list hides it by itself. */
  onDiscarded?: () => void;
  className?: string;
  /** The file on screen. A row in the list has none. */
  file?: ArtifactFile;
}

function discardDraft({ source, draft, onDiscarded }: Props) {
  deleteWithUndo({
    kind: 'draft',
    worker: source.workerId,
    scope: source.projectId,
    key: draft.id,
    title: draft.title,
    verb: 'Discarded',
  });
  onDiscarded?.();
}

export function DraftMenu(props: Props) {
  const { draft, className, file } = props;

  const id = `artifact-draft-menu-${draft.id}`;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            data-testid={id}
            aria-label={`Actions for ${draft.title}`}
            className={cn('text-muted-foreground', className)}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {file && (
            <>
              <SaveArtifactFile {...file} testId={`${id}-save`} />
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem variant="destructive" data-testid={`${id}-discard`} onSelect={() => discardDraft(props)}>
            <Trash2 />
            Discard draft
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
