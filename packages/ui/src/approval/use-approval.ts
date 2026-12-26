import { useCallback, useEffect, useState, type RefObject } from 'react';
import { approvalFailure, approvalWindow, type ApprovalView } from '@/lib/tauri/approval-window';

/** Longer than the app's own minimum, so a click it would refuse is never possible. */
const READ_FIRST_MS = 1500;

export type ApprovalState =
  | { phase: 'opening' }
  | { phase: 'open'; view: ApprovalView; busy: 'approve' | 'decline' | null; problem: string | null }
  | { phase: 'ended'; code: string };

/** The request on screen and the two answers to it. The app closes the window after an answer. */
export function useApproval(valueRef: RefObject<HTMLInputElement | null>) {
  const [state, setState] = useState<ApprovalState>({ phase: 'opening' });
  const [readable, setReadable] = useState(false);
  const fail = useCallback(
    (error: unknown) => {
      const { code, final } = approvalFailure(error);
      if (final && valueRef.current) valueRef.current.value = '';
      setState((current) =>
        final || current.phase !== 'open' ? { phase: 'ended', code } : { ...current, busy: null, problem: code },
      );
    },
    [valueRef],
  );

  useEffect(() => {
    approvalWindow.show().then((view) => setState({ phase: 'open', view, busy: null, problem: null }), fail);
  }, [fail]);

  const expiresAt = state.phase === 'open' ? state.view.request.expiresAt : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const ready = setTimeout(() => setReadable(true), READ_FIRST_MS);
    // The worker decides; this only keeps the window from offering what it would refuse.
    const expired = setTimeout(
      () => setState({ phase: 'ended', code: 'request_expired' }),
      Math.max(0, expiresAt - Date.now()),
    );
    return () => {
      clearTimeout(ready);
      clearTimeout(expired);
    };
  }, [expiresAt]);

  async function answer(kind: 'approve' | 'decline', every = false) {
    if (state.phase !== 'open') return;
    const { request } = state.view;
    setState({ ...state, busy: kind, problem: null });
    try {
      if (kind === 'decline') await approvalWindow.decline(request.id);
      else {
        const typed = request.value === 'with_approval' ? (valueRef.current?.value.trim() ?? '') : null;
        await approvalWindow.approve(request.id, typed, every);
      }
      if (valueRef.current) valueRef.current.value = '';
    } catch (error) {
      fail(error);
    }
  }

  return { state, readable, approve: (every = false) => answer('approve', every), decline: () => answer('decline') };
}
