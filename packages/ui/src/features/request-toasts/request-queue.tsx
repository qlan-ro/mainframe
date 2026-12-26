import { useEffect, useRef, useState, type RefObject } from 'react';
import { mfToast } from '@/lib/toast';
import { GateGuard, GATE_ARM_MS } from '../chat/gates/GateGuard';
import { groupRequests } from './request-model';
import { RequestGroupBody, RequestTitle, RequestToastBody, type RequestToast } from './RequestToastBody';

export function useRequestToastSync(requests: readonly RequestToast[]) {
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [expanded, expand] = useState<string>();
  const [selected, select] = useState<string>();
  const shown = useRef<{ key: string; id: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [generation, advance] = useState(0);
  useDismissOnUnmount(shown, timer);
  const { current, waiting } = groupRequests(
    requests.filter((item) => !later.has(item.key)),
    selected,
  );
  useEffect(() => {
    if (timer.current !== undefined) return;
    const previous = shown.current;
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
      if (previous) mfToast.dismiss(previous.id);
      shown.current = null;
      return;
    }
    // Sonner merges a reused id into the outgoing toast during its exit animation.
    const id = previous?.id ?? crypto.randomUUID();
    shown.current = { key: current.key, id };
    if (selected !== current.key) select(current.key);
    const defer = () => {
      setLater((keys) => new Set(keys).add(current.key));
      select(undefined);
    };
    const pick = (key: string) => {
      expand(undefined);
      select(key);
    };
    const toggle = () => expand(expanded === current.key ? undefined : current.key);
    showRequest(id, current, waiting, expanded === current.key, defer, pick, toggle);
  }, [current, waiting, requests, generation, expanded, selected]);
}

function showRequest(
  id: string,
  current: RequestToast,
  waiting: RequestToast[],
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
        <RequestToastBody request={current} queued={waiting.length > 0} />
        <RequestGroupBody requests={waiting} current={current} expanded={expanded} toggle={toggle} select={pick} />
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
