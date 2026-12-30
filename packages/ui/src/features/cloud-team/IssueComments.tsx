import { SectionHeader } from '@/components/ui/section-header';
import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useRef, useState } from 'react';
import { useKeptState } from '../shared/kept-forms';
import type { CloudApi, CloudComment, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCloudAccount } from '../cloud/account';
import { markNoticeRead, useSavedNotices } from '../cloud/notices';
import { transientCloudFailure } from '../cloud/transient';
import { formatCloudError, formatDateTime, nameOrYou } from './cloud-errors';
import { useReportUnsent, type Unsent } from './unsent';

interface IssueCommentsProps {
  api: CloudApi;
  projectId: string;
  issueId: string;
  revision: number;
  members: readonly CloudMember[];
  self: string;
  onChanged: () => void;
  reportUnsent: (unsent: Unsent) => void;
}

/** The latest comment Cloud told of: a comment doesn't raise the task's revision. It stays the same once its notice is read. */
function useCommentNews(issueId: string) {
  const notices = useSavedNotices(useCloudAccount((s) => s.account?.profile.id));
  const waiting = notices.find(({ kind, itemId }) => kind === 'comment' && itemId === issueId)?.id;
  const [last, setLast] = useState(waiting);
  if (waiting !== undefined && waiting !== last) setLast(waiting);
  return waiting ?? last;
}

export function IssueComments({
  api,
  projectId,
  issueId,
  revision,
  members,
  self,
  onChanged,
  reportUnsent,
}: IssueCommentsProps) {
  const [comments, setComments] = useState<CloudComment[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useKeptState('comment', () => '');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const requestIdRef = useRef(crypto.randomUUID());
  const mountedRef = useRef(true);
  const news = useCommentNews(issueId);
  useReportUnsent({ changed: draft.trim() !== '', saving: submitting }, reportUnsent);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void api.comments(projectId, issueId).then(
      (list) => {
        if (!active) return;
        setComments(list);
        setStatus('ready');
        const profileId = useCloudAccount.getState().account?.profile.id;
        if (profileId)
          for (const kind of ['done', 'comment'] as const) markNoticeRead(profileId, { kind, itemId: issueId });
      },
      (err) => {
        if (!active) return;
        setLoadError(formatCloudError(err, 'Mainframe Cloud didn’t answer.'));
        setStatus((now) => (now === 'ready' && transientCloudFailure(err) ? now : 'error'));
      },
    );
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [api, projectId, issueId, revision, attempt, news]);

  async function addComment() {
    const trimmed = draft.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const created = await api.comment(projectId, issueId, trimmed, requestIdRef.current);
      if (!mountedRef.current) return;
      setComments((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
      setDraft('');
      requestIdRef.current = crypto.randomUUID();
      onChanged();
    } catch (err) {
      if (!mountedRef.current) return;
      setSubmitError(formatCloudError(err, 'Couldn’t post comment. Your draft is preserved.'));
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-3" data-testid="cloud-issues-comments">
      <SectionHeader className="p-0">Comments</SectionHeader>
      <CommentList
        status={status}
        loadError={loadError}
        comments={comments}
        members={members}
        self={self}
        retry={() => {
          setStatus('loading');
          setAttempt((n) => n + 1);
        }}
      />
      <CommentForm
        draft={draft}
        submitting={submitting}
        submitError={submitError}
        onDraftChange={(value) => {
          setDraft(value);
          requestIdRef.current = crypto.randomUUID();
        }}
        onSubmit={() => void addComment()}
      />
    </div>
  );
}

function CommentList({
  status,
  loadError,
  comments,
  members,
  self,
  retry,
}: {
  status: 'loading' | 'ready' | 'error';
  loadError: string;
  retry: () => void;
  comments: readonly CloudComment[];
  members: readonly CloudMember[];
  self: string;
}) {
  if (status === 'loading') {
    return (
      <StateRow state="loading" onRetry={retry} testId="cloud-issues-comments-retry" message="Loading comments…" />
    );
  }
  if (status === 'error') {
    return (
      <StateRow
        state="failed"
        message="Couldn’t load comments"
        reason={loadError}
        onRetry={retry}
        testId="cloud-issues-comments-retry"
      />
    );
  }
  if (comments.length === 0) return null;
  return (
    <ul aria-label="Task comments" className="divide-y divide-border">
      {comments.map((comment) => (
        <li
          key={comment.id}
          className="py-3 text-sm first:pt-0 last:pb-0"
          data-testid={`cloud-issues-comment-${comment.id}`}
        >
          <span className="font-medium">{nameOrYou(members, comment.authorId, self)}</span>{' '}
          <span className="text-meta text-muted-foreground">{formatDateTime(comment.createdAt)}</span>
          <p className="whitespace-pre-wrap wrap-anywhere">{comment.body}</p>
        </li>
      ))}
    </ul>
  );
}

function CommentForm({
  draft,
  submitting,
  submitError,
  onDraftChange,
  onSubmit,
}: {
  draft: string;
  submitting: boolean;
  submitError: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        // The button is disabled while it posts, which would drop the focus.
        field.current?.focus();
        onSubmit();
      }}
    >
      <Label className="sr-only" htmlFor="cloud-issues-comment-input">
        Add a comment
      </Label>
      <Textarea
        ref={field}
        id="cloud-issues-comment-input"
        value={draft}
        readOnly={submitting}
        placeholder="Add a comment…"
        data-testid="cloud-issues-comment-input"
        onChange={(event) => onDraftChange(event.target.value)}
      />
      {submitError && (
        <div data-testid="cloud-issues-comment-error">
          <FieldMessage error={submitError} />
        </div>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
          variant="outline"
          busy={submitting}
          disabledReason={draft.trim() ? undefined : 'Write a comment first'}
          data-testid="cloud-issues-comment-submit"
        >
          {submitError ? 'Try again' : 'Comment'}
        </Button>
      </div>
    </form>
  );
}
