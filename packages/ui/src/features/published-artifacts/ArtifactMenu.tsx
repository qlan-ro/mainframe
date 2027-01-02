import { useState } from 'react';
import { Archive, ArchiveRestore, Eye, Link, MoreHorizontal, Pencil } from 'lucide-react';
import type {
  CloudArtifact,
  CloudArtifactFolder,
  CloudArtifactsApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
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
import { errorMessage } from '../artifact-library/draft-files';
import { SaveArtifactFile, type ArtifactFile } from '../artifact-library/SaveArtifactFile';
import { KeptForm } from '../shared/KeptForm';
import { copyArtifactLink } from './artifact-link';
import { RenameDialog } from './RenameDialog';
import { ReviewDialog } from './ReviewDialog';

export interface ArtifactActions {
  api: CloudArtifactsApi;
  folders: CloudArtifactFolder[];
  members: CloudMember[];
  membershipId: string;
  onChanged: () => void;
}

interface Props extends ArtifactActions {
  artifact: CloudArtifact;
  /** The open version. A row's actions are about the latest one. */
  version?: number;
  className?: string;
  /** The file on screen. A row in the list has none. */
  file?: ArtifactFile;
}

async function toggleArchived({ api, artifact, onChanged }: Props) {
  const archived = !artifact.archived;
  try {
    await api.update(artifact.id, { archived });
    mfToast.success(archived ? 'Archived. Its links still work.' : `${artifact.title} is back in the library`);
    onChanged();
  } catch (error) {
    mfToast.error(archived ? 'Couldn’t archive the artifact' : 'Couldn’t unarchive the artifact', {
      description: errorMessage(error, 'Try again.'),
    });
  }
}

export function ArtifactMenu(props: Props) {
  const { artifact, version, members, membershipId, className, file } = props;
  const [dialog, setDialog] = useState<'rename' | 'review'>();
  const reviewers = members.filter((member) => member.membershipId !== membershipId);
  const close = () => setDialog(undefined);
  const id = `artifact-menu-${artifact.id}`;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-xs"
            variant="ghost"
            data-testid={id}
            aria-label={`Actions for ${artifact.title}`}
            className={cn('text-muted-foreground', className)}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem data-testid={`${id}-copy`} onSelect={() => void copyArtifactLink(artifact)}>
            <Link />
            Copy link
          </DropdownMenuItem>
          {version !== undefined && (
            <DropdownMenuItem
              data-testid={`${id}-copy-version`}
              onSelect={() => void copyArtifactLink(artifact, version)}
            >
              <Link />
              Copy link to v{version}
            </DropdownMenuItem>
          )}
          {file && <SaveArtifactFile {...file} testId={`${id}-save`} />}
          <DropdownMenuItem data-testid={`${id}-rename`} onSelect={() => setDialog('rename')}>
            <Pencil />
            Rename or move…
          </DropdownMenuItem>
          {reviewers.length > 0 && (
            <DropdownMenuItem data-testid={`${id}-review`} onSelect={() => setDialog('review')}>
              <Eye />
              Request review…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem data-testid={`${id}-archive`} onSelect={() => void toggleArchived(props)}>
            {artifact.archived ? <ArchiveRestore /> : <Archive />}
            {artifact.archived ? 'Unarchive' : 'Archive'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <KeptForm open={dialog === 'rename'} onOpen={() => setDialog('rename')} onClose={close}>
        {(done) => <RenameDialog {...props} onClose={done} />}
      </KeptForm>
      <KeptForm open={dialog === 'review'} onOpen={() => setDialog('review')} onClose={close}>
        {(done) => (
          <ReviewDialog {...props} version={version ?? artifact.latestVersion} reviewers={reviewers} onClose={done} />
        )}
      </KeptForm>
    </>
  );
}
