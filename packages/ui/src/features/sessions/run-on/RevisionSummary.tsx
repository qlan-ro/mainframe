/** The origin's commit next to this worker's, before the draft runs here. */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { CheckoutComparison, CheckoutInfo, CheckoutSummaryStatus } from './checkout';
import { Mono } from './panel-parts';
import type { RunOnArrivalView } from './use-run-on-arrival';

const STATUS: Record<Exclude<CheckoutSummaryStatus, 'unavailable'>, string> = {
  match: 'Commits match',
  mismatch: 'Commit mismatch',
  uncommitted: 'Same commit · uncommitted changes',
};

function describeRef(checkout: CheckoutInfo | undefined): string {
  if (checkout == null) return 'unavailable';
  if (!checkout.isGitRepo) return 'not a Git repo';
  return checkout.branch ?? 'detached HEAD';
}

function RevisionRow({
  testId,
  label,
  checkout,
  commit,
}: {
  testId: string;
  label: string;
  checkout?: CheckoutInfo;
  commit: string | null;
}) {
  const refLabel = describeRef(checkout);
  const commitLabel = commit ?? (checkout?.isGitRepo ? 'no commits' : 'unavailable');
  return (
    <div data-testid={testId} className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-muted-foreground">
      <dt className="font-medium text-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
        <span>{refLabel}</span>
        <Mono title={checkout?.commit ?? undefined}>{commitLabel}</Mono>
        {checkout && checkout.uncommitted > 0 && (
          <span className="text-warning">({checkout.uncommitted} uncommitted)</span>
        )}
      </dd>
    </div>
  );
}

export function RevisionSummary({
  view,
  workerCheckout,
  comparison,
}: {
  view: RunOnArrivalView;
  workerCheckout?: CheckoutInfo;
  comparison: CheckoutComparison;
}) {
  const { status, differences } = comparison;
  if (status === 'unavailable')
    return (
      <p data-testid="run-on-own-copy" className="text-muted-foreground">
        {view.workerLabel} uses its own copy of the files. Nothing is copied from{' '}
        {workerInSentence(view.handoff.origin.worker.label)}.
      </p>
    );
  const tone =
    status === 'match' ? 'text-success' : differences.some((d) => d.staysBehind) ? 'text-warning' : 'text-foreground';
  return (
    <div data-testid="run-on-revisions" className="flex min-w-0 flex-col gap-1">
      <p data-testid="run-on-revision-status" data-status={status} className={`font-medium ${tone}`}>
        {STATUS[status]}
      </p>
      <dl className="flex min-w-0 flex-col gap-0.5">
        <RevisionRow
          testId="run-on-origin-revision"
          label={view.handoff.origin.worker.label}
          checkout={view.handoff.origin.project?.checkout}
          commit={comparison.originCommit}
        />
        <RevisionRow
          testId="run-on-worker-revision"
          label={view.workerLabel}
          checkout={workerCheckout}
          commit={comparison.workerCommit}
        />
      </dl>
    </div>
  );
}
