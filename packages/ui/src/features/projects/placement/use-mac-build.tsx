/** The inline choice and the wait a Mac build shows under the composer, before anything is sent. */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatCommitPair } from '@/features/sessions/run-on/checkout';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { HomeRef } from './consult-links';
import { cancelled, sendMacBuild, type BuildReview } from './mac-build';
import type { RemoteBot } from './placement-store';
import { workerLabel } from './worker-client';

const RETRY_MS = 5000;

type Pending =
  | { kind: 'checking' }
  | { kind: 'review'; review: BuildReview; bot: string; answer: (build: boolean) => void }
  | { kind: 'waiting'; macLabel: string; cancel: () => void };

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

function later(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(cancelled());
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(cancelled())), { once: true });
  });
}

function Review({ pending }: { pending: Extract<Pending, { kind: 'review' }> }) {
  const { review, bot, answer } = pending;
  const [, mac] = formatCommitPair(review.home.commit ?? '', review.mac.commit ?? '');
  return (
    <div
      role="group"
      aria-label="Checkout review"
      data-testid="mac-build-review"
      className="grid gap-1 rounded-md border border-border px-2 py-1.5 text-foreground"
    >
      <p className="font-medium">
        {review.changed ? 'The checkouts changed. Choose again.' : `${review.macLabel} isn’t at the same checkout.`}
      </p>
      <ul className="list-disc pl-4 text-muted-foreground">
        {review.differences.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      <p>
        {bot} would build {workerInSentence(review.macLabel)} at <code className="font-mono">{mac}</code>
        {review.mac.uncommitted > 0 && ` with ${plural(review.mac.uncommitted, 'uncommitted file')}`}. Nothing from{' '}
        {review.homeLabel} is copied.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="xs" data-testid="mac-build-use" onClick={() => answer(true)}>
          Build {workerInSentence(review.macLabel)}’s checkout
        </Button>
        <Button size="xs" variant="outline" data-testid="mac-build-cancel" onClick={() => answer(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Waiting({ pending }: { pending: Extract<Pending, { kind: 'waiting' }> }) {
  return (
    <div data-testid="mac-build-waiting" className="flex flex-wrap items-center gap-2">
      <span>
        Waiting for {workerInSentence(pending.macLabel)}. The build starts when it reconnects and both checkouts still
        match what you approved.
      </span>
      <Button size="xs" variant="outline" data-testid="mac-build-cancel" onClick={pending.cancel}>
        Cancel
      </Button>
    </div>
  );
}

const SENDING: Record<Pending['kind'], string> = {
  checking: 'Checking both checkouts…',
  review: 'Choose a checkout to build.',
  waiting: 'Waiting to send the build…',
};

/** Sends a Mac build, showing its checkout review or wait inline. Leaving `threadId` drops what waits. */
export function useMacBuild(threadId?: string) {
  const [pending, setPending] = useState<Pending>();
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), [threadId]);

  async function send(home: HomeRef, bot: RemoteBot, question: string) {
    const controller = new AbortController();
    let answer: ((build: boolean) => void) | undefined;
    stop.current = () => (controller.abort(), answer?.(false));
    setPending({ kind: 'checking' });
    try {
      return await sendMacBuild(home, bot, question, {
        signal: controller.signal,
        decide: (review) =>
          new Promise<boolean>((resolve) => {
            answer = (build) => (setPending({ kind: 'checking' }), resolve(build));
            setPending({ kind: 'review', review, bot: bot.name, answer });
          }),
        retryLater: () => {
          setPending({ kind: 'waiting', macLabel: workerLabel(bot.workerId), cancel: () => controller.abort() });
          return later(RETRY_MS, controller.signal);
        },
      });
    } finally {
      stop.current = undefined;
      setPending(undefined);
    }
  }

  const panel =
    pending?.kind === 'review' ? (
      <Review pending={pending} />
    ) : pending?.kind === 'waiting' ? (
      <Waiting pending={pending} />
    ) : null;
  return { send, panel, cancel: () => stop.current?.(), sending: pending && SENDING[pending.kind] };
}
