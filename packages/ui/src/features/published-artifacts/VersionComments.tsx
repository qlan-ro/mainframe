import { useState } from 'react';
import type { CloudArtifactsApi, CloudArtifactSnapshot } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudIssue, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/ui/section-header';
import { Textarea } from '@/components/ui/textarea';
import { formatCompactTime } from '../sessions/compact-time';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { EarlierComments } from './EarlierComments';
import { ActionError } from './Fields';
import { LinkedIssues } from './LinkedIssues';
import { memberName } from './members';
import { useAction, useRequestIds } from './requests';

export interface VersionProps {
  api: CloudArtifactsApi;
  members: CloudMember[];
  issues: CloudIssue[];
  snapshot: CloudArtifactSnapshot;
  onChanged: () => void;
}

type Comment = CloudArtifactSnapshot['comments'][number];

function CommentRow({
  comment,
  members,
  busy,
  toggle,
}: Pick<VersionProps, 'members'> & { comment: Comment; busy: boolean; toggle: () => void }) {
  const now = useNow();
  const { resolvedAt } = comment;
  return (
    <li className={cn('flex items-start gap-3 py-3', resolvedAt && 'text-muted-foreground')}>
      <div className="min-w-0 flex-1">
        <p className="text-meta text-muted-foreground">
          <span className="font-medium text-foreground">{memberName(members, comment.authorId)}</span>{' '}
          {formatCompactTime(Date.parse(comment.createdAt), now)}
        </p>
        <p className="wrap-anywhere whitespace-pre-wrap">{comment.body}</p>
      </div>
      {resolvedAt && (
        <span className="py-1 text-meta">Resolved by {memberName(members, comment.resolvedBy ?? '')}</span>
      )}
      <Button
        size="xs"
        variant="ghost"
        data-testid={`published-${resolvedAt ? 'reopen' : 'resolve'}-${comment.id}`}
        disabled={busy}
        onClick={toggle}
      >
        {resolvedAt ? 'Reopen' : 'Resolve'}
      </Button>
    </li>
  );
}

function Comments({ snapshot, api, members, onChanged }: VersionProps) {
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
  function toggle({ id, resolvedAt }: Comment) {
    void action.run(async () => {
      await (resolvedAt ? api.reopen(ref, id) : api.resolve(ref, id));
      onChanged();
    });
  }
  return (
    <section aria-label={`Comments on v${ref.version}`}>
      {!snapshot.comments.length && <p className="pb-3 text-muted-foreground">No comments on v{ref.version} yet.</p>}
      <ul className="divide-y divide-border">
        {snapshot.comments.map((comment) => (
          <CommentRow
            key={comment.id}
            comment={comment}
            members={members}
            busy={action.busy}
            toggle={() => toggle(comment)}
          />
        ))}
      </ul>
      <Textarea
        aria-label="Comment"
        placeholder={`Comment on v${ref.version}`}
        data-testid="published-comment"
        disabled={action.busy}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="mt-2 flex items-center justify-end gap-3">
        <ActionError error={action.error} />
        <Button size="sm" data-testid="published-add-comment" disabled={action.busy || !body.trim()} onClick={submit}>
          Comment
        </Button>
      </div>
    </section>
  );
}

function Reviews({ snapshot, members }: Pick<VersionProps, 'snapshot' | 'members'>) {
  if (!snapshot.reviews.length) return null;
  return (
    <section aria-label="Reviews">
      <SectionHeader className="px-0">Reviews</SectionHeader>
      <ul className="divide-y divide-border">
        {snapshot.reviews.map((review) => (
          <li key={review.id} className="flex items-baseline gap-3 py-2">
            <span className="min-w-0 flex-1 wrap-anywhere">
              {memberName(members, review.reviewerId)}
              {review.note && <span className="text-muted-foreground"> · {review.note}</span>}
            </span>
            <span className="text-meta text-muted-foreground">{review.reviewedAt ? 'Reviewed' : 'Waiting'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function VersionComments(props: VersionProps & { onVersion: (version: number) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto px-6 py-4 text-sm">
      <div className="mx-auto flex max-w-[72ch] flex-col gap-6">
        <Comments {...props} />
        <EarlierComments versions={props.snapshot.earlierComments} onOpen={props.onVersion} />
        <Reviews {...props} />
        <LinkedIssues {...props} />
      </div>
    </div>
  );
}
