import { useState } from 'react';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { errorMessage } from './draft-files';
import type { DraftSource } from './draft-source';

interface Props {
  source: DraftSource;
  draft: ArtifactDraftSummary;
  onDiscarded: () => void;
  className?: string;
}

async function discard({ source, draft, onDiscarded }: Props) {
  try {
    await source.remove(draft.id);
    mfToast.success(draft.base ? 'Draft discarded. The published version is unchanged.' : 'Draft discarded');
    onDiscarded();
  } catch (error) {
    mfToast.error('Couldn’t discard the draft', { description: errorMessage(error, 'Try again.') });
  }
}

export function DraftMenu(props: Props) {
  const { draft, className } = props;
  const [asking, setAsking] = useState(false);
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
          <DropdownMenuItem variant="destructive" data-testid={`${id}-discard`} onSelect={() => setAsking(true)}>
            <Trash2 />
            Discard draft…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={asking}
        testid={`${id}-confirm`}
        title={`Discard “${draft.title}”?`}
        body={
          draft.base
            ? 'Your private draft is deleted. The published version stays as it is.'
            : 'This deletes the draft for good. It was never published, so there is no other copy in Mainframe.'
        }
        confirmLabel="Discard draft"
        destructive
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          void discard(props);
        }}
      />
    </>
  );
}
