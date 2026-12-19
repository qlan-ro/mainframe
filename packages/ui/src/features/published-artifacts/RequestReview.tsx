import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ActionError, Choice } from './Fields';
import { useAction, useRequestIds } from './requests';
import type { ActivityProps } from './VersionActivity';

function ReviewerChoice({
  reviewers,
  value,
  busy,
  onChange,
}: {
  reviewers: ActivityProps['members'];
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Choice
      aria-label="Reviewer"
      data-testid="published-reviewer"
      value={value}
      disabled={busy}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Select a reviewer</option>
      {reviewers.map((member) => (
        <option key={member.membershipId} value={member.membershipId}>
          {member.name}
        </option>
      ))}
    </Choice>
  );
}

export function RequestReview({ snapshot, api, members, membershipId, onChanged }: Omit<ActivityProps, 'issues'>) {
  const [reviewerId, setReviewer] = useState('');
  const [note, setNote] = useState('');
  const action = useAction();
  const ids = useRequestIds();
  const ref = snapshot.version;
  const reviewers = members.filter((member) => member.membershipId !== membershipId);
  function requestReview() {
    const key = JSON.stringify([reviewerId, note.trim()]);
    void action.run(async () => {
      await api.requestReview(ref, { reviewerId, note: note.trim(), requestId: ids.id(key) });
      ids.clear(key);
      setReviewer('');
      setNote('');
      onChanged();
    });
  }
  if (!reviewers.length) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <ReviewerChoice reviewers={reviewers} value={reviewerId} busy={action.busy} onChange={setReviewer} />
        <Input
          aria-label="Review note"
          placeholder="Review note"
          data-testid="published-review-note"
          value={note}
          disabled={action.busy}
          onChange={(event) => setNote(event.target.value)}
        />
        <Button
          size="sm"
          data-testid="published-request-review"
          disabled={action.busy || !reviewerId}
          onClick={requestReview}
        >
          Request review
        </Button>
      </div>

      <ActionError error={action.error} />
    </div>
  );
}
