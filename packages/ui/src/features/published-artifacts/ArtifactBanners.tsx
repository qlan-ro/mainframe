import { Archive, CloudOff, Eye, History } from 'lucide-react';
import type { CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { Button } from '@/components/ui/button';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { isChanged } from '../artifact-library/own-draft';
import { ArtifactBanner } from '../artifact-library/ArtifactBanner';
import { CLOUD_AWAY, useCloudAway } from '../cloud/CloudAway';
import { ActionError } from './Fields';
import type { ArtifactActions } from './ArtifactMenu';
import { memberName } from './members';
import { useAction } from './requests';

interface Props extends ArtifactActions {
  snapshot: CloudArtifactSnapshot;
  busy: boolean;
  draft?: ArtifactDraftSummary;
  findingDraft?: boolean;
  onOpenDraft?: () => void;
  onLatest: () => void;
  onRestore: () => void;
}

function ReviewBanner({ snapshot, api, members, membershipId, onChanged }: Props) {
  const action = useAction();
  const review = snapshot.reviews.find((r) => r.reviewerId === membershipId && !r.reviewedAt);
  if (!review) return null;
  const { version } = snapshot.version;
  function markReviewed() {
    void action.run(async () => {
      await api.markReviewed(snapshot.version, review!.id);
      onChanged();
    });
  }
  return (
    <ArtifactBanner
      icon={Eye}
      testId="artifact-review-banner"
      actions={
        <>
          <ActionError error={action.error} />
          <Button
            size="xs"
            variant="outline"
            data-testid="artifact-mark-reviewed"
            disabled={action.busy}
            onClick={markReviewed}
          >
            Mark reviewed
          </Button>
        </>
      }
    >
      {memberName(members, review.authorId)} asked you to review v{version}
      {review.note ? `: ${review.note}` : '.'}
    </ArtifactBanner>
  );
}

function OldVersionBanner({ snapshot, busy, onLatest, onRestore }: Props) {
  const { artifact, version } = snapshot;
  if (artifact.latestVersion === version.version) return null;
  return (
    <ArtifactBanner
      icon={History}
      testId="artifact-old-version"
      actions={
        <>
          <Button size="xs" variant="ghost" data-testid="artifact-restore" disabled={busy} onClick={onRestore}>
            Restore as a draft
          </Button>
          <Button size="xs" variant="outline" data-testid="artifact-latest" onClick={onLatest}>
            Show latest
          </Button>
        </>
      }
    >
      You’re viewing v{version.version}. The latest is v{artifact.latestVersion}.
    </ArtifactBanner>
  );
}

function OlderDraft({ draft, snapshot, busy, findingDraft, onOpenDraft }: Props) {
  const latest = snapshot.artifact.latestVersion;
  if (!draft?.base || !isChanged(draft) || draft.base.version >= latest || !onOpenDraft) return null;
  return (
    <ArtifactBanner
      icon={History}
      testId="artifact-older-draft"
      actions={
        <Button
          size="xs"
          variant="outline"
          data-testid="artifact-open-older-draft"
          disabled={busy || findingDraft}
          onClick={onOpenDraft}
        >
          Open v{draft.base.version} draft
        </Button>
      }
    >
      Your draft has changes based on v{draft.base.version}. Edit starts a new draft from v{latest}.
    </ArtifactBanner>
  );
}

export function ArtifactBanners(props: Props) {
  const away = useCloudAway();
  return (
    <>
      {away && (
        <ArtifactBanner icon={CloudOff} testId="artifact-cloud-away">
          {CLOUD_AWAY}
        </ArtifactBanner>
      )}
      {props.snapshot.artifact.archived && (
        <ArtifactBanner icon={Archive} testId="artifact-archived">
          Archived. Its links still work.
        </ArtifactBanner>
      )}
      <OldVersionBanner {...props} />
      <OlderDraft {...props} />
      <ReviewBanner {...props} />
    </>
  );
}
