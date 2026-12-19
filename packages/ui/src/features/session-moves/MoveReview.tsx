import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import type { MovePhase, MovePlan } from './move-flow';

type Listing<T> = { total: number; items: T[] };

const PHASE: Record<MovePhase | 'check', string> = {
  check: 'Checking the session…',
  export: 'Reading the reviewed changes…',
  stage: 'Preparing a fresh worktree…',
  commit: 'Making the original read-only…',
  activate: 'Opening the continuation…',
};

export function Section<T>({
  title,
  list,
  render,
}: {
  title: string;
  list: Listing<T>;
  render: (item: T) => ReactNode;
}) {
  if (!list.total) return null;
  const more = list.total - list.items.length;
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">
        {title} · {list.total}
      </h3>
      <ul className="flex min-w-0 flex-col gap-0.5 font-mono text-xs">
        {list.items.map((item, i) => (
          <li key={i} className="wrap-anywhere">
            {render(item)}
          </li>
        ))}
        {more > 0 && <li className="text-muted-foreground">and {more} more</li>}
      </ul>
    </section>
  );
}

function Transcript({ rows }: { rows: MovePlan['rows'] }) {
  return (
    <section className="flex min-h-0 min-w-0 flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">Conversation · {rows.length} messages</h3>
      <ol
        data-testid="session-move-transcript"
        className="max-h-48 min-h-0 overflow-auto rounded-md border border-border p-2 text-xs"
      >
        {rows.map((row, i) => (
          <li key={i} className="py-1 whitespace-pre-wrap wrap-anywhere">
            <span className="font-medium capitalize">{row.role}</span>: {row.text}
          </li>
        ))}
      </ol>
    </section>
  );
}

interface MoveReviewProps {
  plan: MovePlan;
  label: string;
  phase?: MovePhase | 'check';
  confirm: () => void;
  cancel: () => void;
}

export function MoveReview({ plan, label, phase, confirm, cancel }: MoveReviewProps) {
  const { git } = plan.review;
  const locked = phase === 'commit' || phase === 'activate';
  const kb = Math.max(1, Math.round(git.payloadBytes / 1024));
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-auto" data-testid="session-move-review-body">
        <h3 className="text-sm font-medium">{plan.title}</h3>
        <p className="text-sm">
          {git.branch ? `Branch ${git.branch}` : 'Detached checkout'} · {kb} KB of Git changes go to a fresh worktree on{' '}
          {label}. Your existing checkout stays as it is. Replies will use the {plan.adapterId} account on {label}.
        </p>
        <Section
          title="Commits missing on the destination"
          list={git.commits}
          render={(c) => `${c.sha.slice(0, 8)} ${c.subject}`}
        />
        <Section title="Staged" list={git.staged} render={(c) => `${c.kind} ${c.path}`} />
        <Section title="Unstaged and new" list={git.unstaged} render={(c) => `${c.kind} ${c.path}`} />
        <Transcript rows={plan.rows} />
        <Section title="Stays behind: ignored files" list={git.ignored} render={(path) => path} />
        <p className="text-xs text-muted-foreground">
          Sign-ins, drafts and provider context stay here. Tool output moves as plain text. Nothing syncs back later.
        </p>
      </div>
      {phase && (
        <p role="status" className="text-sm text-muted-foreground">
          {PHASE[phase]}
        </p>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={cancel} disabled={locked} data-testid="session-move-cancel">
          Cancel
        </Button>
        <Button disabled={!!phase} onClick={confirm} data-testid="session-move-confirm">
          Continue on {label}
        </Button>
      </DialogFooter>
    </>
  );
}
