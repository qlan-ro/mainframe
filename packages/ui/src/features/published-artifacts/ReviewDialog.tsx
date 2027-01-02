import { useState } from 'react';
import type { CloudArtifact } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Textarea } from '@/components/ui/textarea';
import { mfToast } from '@/lib/toast';
import type { ArtifactActions } from './ArtifactMenu';
import { Choice } from './Fields';
import { FormDialog } from './FormDialog';
import { useAction, useRequestIds } from './requests';

interface Props extends Pick<ArtifactActions, 'api' | 'onChanged'> {
  artifact: CloudArtifact;
  version: number;
  reviewers: CloudMember[];
  onClose: () => void;
}

export function ReviewDialog({ api, artifact, version, reviewers, onChanged, onClose }: Props) {
  const [reviewerId, setReviewer] = useState(reviewers.length === 1 ? reviewers[0]!.membershipId : '');
  const [note, setNote] = useState('');
  const action = useAction();
  const ids = useRequestIds();
  return (
    <FormDialog
      title="Request review"
      description={`They’ll see a request for v${version} of ${artifact.title} in Artifacts.`}
      submit="Request review"
      testId="artifact-review"
      ready={!!reviewerId}
      changed={!!note.trim()}
      notice="The review request wasn’t sent"
      action={action}
      onClose={onClose}
      onSubmit={async () => {
        const requestId = ids.id(JSON.stringify([reviewerId, note.trim()]));
        await api.requestReview({ artifactId: artifact.id, version }, { reviewerId, note: note.trim(), requestId });
        mfToast.success(`Requested a review of v${version}`);
        onChanged();
      }}
    >
      <label className="flex flex-col gap-1.5">
        Reviewer
        <Choice
          label="Reviewer"
          testId="artifact-review-reviewer"
          className="w-full"
          placeholder="Select a member"
          options={reviewers.map((member) => ({ value: member.membershipId, label: member.name }))}
          value={reviewerId}
          onChange={setReviewer}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        Note
        <Textarea
          data-testid="artifact-review-note"
          placeholder="What should they look at? (optional)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
    </FormDialog>
  );
}
