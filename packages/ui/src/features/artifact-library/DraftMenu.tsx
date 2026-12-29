import { askBeside } from '@/features/settings/panes/shared/ask-beside';
import { requestConfirm } from '@/lib/confirm-bridge';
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
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { errorMessage } from './draft-files';
import { questionWorker, type DraftSource } from './draft-source';

interface Props {
  source: DraftSource;
  draft: ArtifactDraftSummary;
  onDiscarded: () => void;
  className?: string;
  /** The file on screen. A row in the list has none. */
  file?: ArtifactFile;
}

async function askDiscard({ source, draft, onDiscarded }: Props, anchor: HTMLElement) {
  const discarded = await requestConfirm({
    anchor,
    worker: questionWorker(source),
    title: 'Discard draft?',
    name: draft.title,
    body: draft.base
      ? 'Your private draft is deleted. The published version stays as it is.'
      : 'This deletes the draft for good. It was never published, so there is no other copy in Mainframe.',
    action: () =>
      source.remove(draft.id).catch((error: unknown) => {
        throw new Error(errorMessage(error, 'The draft wasn’t discarded. Try again.'));
      }),
    confirmLabel: 'Discard draft',
    pendingLabel: 'Discarding…',
    destructive: true,
    testid: `artifact-draft-menu-${draft.id}-confirm`,
  });
  if (!discarded) return;
  mfToast.success(draft.base ? 'Draft discarded. The published version is unchanged.' : 'Draft discarded');
  onDiscarded();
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
          <DropdownMenuItem
            variant="destructive"
            data-testid={`${id}-discard`}
            onSelect={(event) => void askDiscard(props, askBeside(event))}
          >
            <Trash2 />
            Discard draft…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
