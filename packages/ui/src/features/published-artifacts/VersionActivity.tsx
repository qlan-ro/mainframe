import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { RequestReview } from './RequestReview';
import { Textarea } from '@/components/ui/textarea';
import type { CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { PublishedLibraryProps } from './PublishedLibrary';
import { ActionError, Choice } from './Fields';
import { useAction, useRequestIds } from './requests';

export type ActivityProps = Pick<PublishedLibraryProps, 'api' | 'members' | 'issues' | 'membershipId' | 'onChanged'> & {
  snapshot: CloudArtifactSnapshot;
};

export function memberName(members: PublishedLibraryProps['members'], id: string) {
  return members.find((member) => member.membershipId === id)?.name ?? 'Former member';
}

function CommentList({
  comments,
  members,
  busy,
  resolve,
}: Pick<ActivityProps, 'members'> & {
  comments: CloudArtifactSnapshot['comments'];
  busy: boolean;
  resolve: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {comments.map((comment) => (
        <li key={comment.id} className="space-y-1 py-2">
          <p className="text-xs text-muted-foreground">
            {memberName(members, comment.authorId)} · {new Date(comment.createdAt).toLocaleString()}
          </p>
          <p className="whitespace-pre-wrap break-words">{comment.body}</p>
          {comment.resolvedAt ? (
            <p className="text-xs text-muted-foreground">Resolved by {memberName(members, comment.resolvedBy ?? '')}</p>
          ) : (
            <Button
              size="xs"
              variant="outline"
              data-testid={`published-resolve-${comment.id}`}
              disabled={busy}
              onClick={() => resolve(comment.id)}
            >
              Resolve
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Comments({ snapshot, api, members, onChanged }: ActivityProps) {
  const [body, setBody] = useState('');
  const action = useAction();
  const ids = useRequestIds();
  const ref = snapshot.version;
  function submit() {
    const message = body.trim();
    if (!message) return;
    void action.run(async () => {
      await api.comment(ref, message, ids.id(message));
      ids.clear(message);
      setBody('');
      onChanged();
    });
  }
  return (
    <section className="space-y-2">
      <h3 className="text-title font-semibold">Comments on v{ref.version}</h3>
      {snapshot.comments.length === 0 && <p className="text-muted-foreground">No comments yet.</p>}
      <CommentList
        comments={snapshot.comments}
        members={members}
        busy={action.busy}
        resolve={(id) =>
          void action.run(async () => {
            await api.resolve(ref, id);
            onChanged();
          })
        }
      />
      <Textarea
        aria-label="Comment"
        placeholder={`Comment on v${ref.version}`}
        data-testid="published-comment"
        disabled={action.busy}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <Button size="sm" data-testid="published-add-comment" disabled={action.busy || !body.trim()} onClick={submit}>
        Add comment
      </Button>
      <ActionError error={action.error} />
    </section>
  );
}

function ReviewList({
  reviews,
  members,
  membershipId,
  busy,
  markReviewed,
}: Pick<ActivityProps, 'members' | 'membershipId'> & {
  reviews: CloudArtifactSnapshot['reviews'];
  busy: boolean;
  markReviewed: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-border">
      {reviews.map((review) => (
        <li key={review.id} className="space-y-1 py-2">
          <p>
            {memberName(members, review.reviewerId)} · {review.reviewedAt ? 'Reviewed' : 'Review requested'}
          </p>
          {review.note && <p className="whitespace-pre-wrap break-words text-muted-foreground">{review.note}</p>}
          {!review.reviewedAt && review.reviewerId === membershipId && (
            <Button
              size="xs"
              variant="outline"
              data-testid={`published-review-complete-${review.id}`}
              disabled={busy}
              onClick={() => markReviewed(review.id)}
            >
              Mark reviewed
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Reviews({ snapshot, api, members, membershipId, onChanged }: ActivityProps) {
  const action = useAction();
  const ref = snapshot.version;
  return (
    <section className="space-y-2">
      <h3 className="text-title font-semibold">Reviews of v{ref.version}</h3>
      {!snapshot.reviews.length && <p className="text-muted-foreground">No reviews requested.</p>}
      <ReviewList
        reviews={snapshot.reviews}
        members={members}
        membershipId={membershipId}
        busy={action.busy}
        markReviewed={(id) =>
          void action.run(async () => {
            await api.markReviewed(ref, id);
            onChanged();
          })
        }
      />
      <ActionError error={action.error} />
      <RequestReview
        snapshot={snapshot}
        api={api}
        members={members}
        membershipId={membershipId}
        onChanged={onChanged}
      />
    </section>
  );
}

function LinkedIssues({ issueIds, issues }: Pick<ActivityProps, 'issues'> & { issueIds: string[] }) {
  return issueIds.length ? (
    <ul className="list-disc space-y-1 pl-5">
      {issueIds.map((id) => (
        <li className="break-words" key={id}>
          {issues.find((issue) => issue.id === id)?.title ?? 'Unavailable issue'}
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-muted-foreground">No linked issues.</p>
  );
}

function IssueLinks({ snapshot, api, issues, onChanged }: ActivityProps) {
  const [selected, setSelected] = useState('');
  const action = useAction();
  const options = issues.filter((issue) => !snapshot.issueIds.includes(issue.id));
  const issueId = options.some((issue) => issue.id === selected) ? selected : '';
  return (
    <section className="space-y-2">
      <h3 className="text-title font-semibold">Issues linked to v{snapshot.version.version}</h3>
      <LinkedIssues issueIds={snapshot.issueIds} issues={issues} />
      {!!options.length && (
        <div className="flex flex-wrap items-center gap-2">
          <Choice
            aria-label="Issue"
            data-testid="published-issue"
            value={issueId}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Select an issue</option>
            {options.map((issue) => (
              <option key={issue.id} value={issue.id}>
                {issue.title}
              </option>
            ))}
          </Choice>
          <Button
            size="sm"
            variant="outline"
            data-testid="published-link-issue"
            disabled={action.busy || !issueId}
            onClick={() =>
              void action.run(async () => {
                await api.link(snapshot.version, issueId);
                setSelected('');
                onChanged();
              })
            }
          >
            Link issue
          </Button>
        </div>
      )}
      <ActionError error={action.error} />
    </section>
  );
}

export function VersionActivity({ initial, ...props }: ActivityProps & { initial?: 'reviews' }) {
  return (
    <div className="space-y-4">
      {initial === 'reviews' && <Reviews {...props} />}
      <Comments {...props} />
      {initial !== 'reviews' && <Reviews {...props} />}
      <IssueLinks {...props} />
    </div>
  );
}
