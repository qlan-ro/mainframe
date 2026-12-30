import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useIsWriting } from '../chat/composer/writing';
import { forgetFailures, useHeldFailures, type HeldFailure } from './held-failures';
import { mfToast } from '@/lib/toast';
import { GateGuard, GATE_ARM_MS } from '../chat/gates/GateGuard';
import { groupRequests } from './request-model';
import type { RequestToast } from './describe-gate';
import { RequestGroupBody, RequestTitle, RequestToastBody } from './RequestToastBody';

const NONE: readonly HeldFailure[] = [];

/** While a message is written nothing new comes up: only the notice that was there already stays, as it was. */
function useHeldBack(requests: readonly RequestToast[]) {
  const writing = useIsWriting();
  const before = useRef<ReadonlySet<string>>(new Set());
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null);
  if (writing && !known) setKnown(before.current);
  if (!writing && known) setKnown(null);
  useEffect(() => {
    if (!writing) before.current = new Set(requests.map(({ key }) => key));
  }, [writing, requests]);
  return useMemo(() => (known ? requests.filter(({ key }) => known.has(key)) : requests), [known, requests]);
}

/** With no request to go with, what failed is a notice of its own. */
function tellFailures(failed: readonly HeldFailure[]) {
  const [first] = failed;
  if (!first) return;
  const one = failed.length === 1;
  mfToast({
    type: 'warning',
    title: one ? first.session : `${failed.length} sub-agents failed`,
    description: one ? 'Failed' : failed.map(({ session }) => session).join(', '),
    chatId: one ? first.chatId : undefined,
  });
  forgetFailures();
}

export function useRequestToastSync(all: readonly RequestToast[]) {
  const requests = useHeldBack(all);
  const writing = useIsWriting();
  const heldFailures = useHeldFailures((s) => s.failed);
  const failed = writing ? NONE : heldFailures;
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [expanded, expand] = useState<string>();
  const [selected, select] = useState<string>();
  const shown = useRef<{ key: string; id: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [generation, advance] = useState(0);
  useDismissOnUnmount(shown, timer);
  useEffect(() => {
    if (timer.current !== undefined) return;
    const previous = shown.current;
    const { current, waiting } = groupRequests(
      requests.filter((item) => !later.has(item.key)),
      selected ?? previous?.key,
    );
    if (previous && !requests.some((item) => item.key === previous.key)) {
      mfToast.dismiss(previous.id);
      shown.current = null;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        select(undefined);
        expand(undefined);
        advance(generation + 1);
      }, GATE_ARM_MS);
      return;
    }
    if (!current) {
      tellFailures(failed);
      if (previous) mfToast.dismiss(previous.id);
      shown.current = null;
      return;
    }
    // Sonner merges a reused id into the outgoing toast during its exit animation.
    const id = previous?.id ?? crypto.randomUUID();
    shown.current = { key: current.key, id };
    const defer = () => {
      setLater((keys) => new Set(keys).add(current.key));
      forgetFailures();
      select(undefined);
    };
    const pick = (key: string) => {
      expand(undefined);
      select(key);
    };
    const toggle = () => expand(expanded === current.key ? undefined : current.key);
    showRequest(id, current, { waiting, failed }, expanded === current.key, defer, pick, toggle);
  }, [later, requests, failed, generation, expanded, selected]);
}

function showRequest(
  id: string,
  current: RequestToast,
  { waiting, failed }: { waiting: RequestToast[]; failed: readonly HeldFailure[] },
  expanded: boolean,
  defer: () => void,
  pick: (key: string) => void,
  toggle: () => void,
) {
  mfToast.request({
    id,
    tone: current.kind === 'gate' ? 'warning' : 'info',
    title: (
      <GateGuard key={current.key}>
        <RequestTitle request={current} later={defer} />
      </GateGuard>
    ),
    body: (
      <GateGuard key={current.key}>
        <RequestToastBody request={current} queued={waiting.length + failed.length > 0} />
        <RequestGroupBody
          requests={waiting}
          failed={failed}
          current={current}
          expanded={expanded}
          toggle={toggle}
          select={pick}
        />
      </GateGuard>
    ),
  });
}

function useDismissOnUnmount(
  shown: RefObject<{ id: string } | null>,
  timer: RefObject<ReturnType<typeof setTimeout> | undefined>,
) {
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      if (shown.current) mfToast.dismiss(shown.current.id);
      shown.current = null;
    },
    [shown, timer],
  );
}
