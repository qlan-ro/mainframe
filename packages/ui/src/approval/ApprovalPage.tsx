import { useEffect, useRef, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { approvalWindow } from '@/lib/tauri/approval-window';
import { finalProblem, openProblem } from './problem-text';
import { workerText } from './request-text';
import { RequestDetails } from './RequestDetails';
import { useApproval, type ApprovalState } from './use-approval';
import { useFilled, ValueField } from './ValueField';

const close = () => {
  approvalWindow.dismiss().catch((error: unknown) => console.warn('[approval] could not close', error));
};

/** Escape leaves the request waiting, like the window's close button. */
function useEscape() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function ApprovalPage() {
  useEscape();
  const valueRef = useRef<HTMLInputElement>(null);
  const approval = useApproval(valueRef);
  const { state } = approval;
  if (state.phase === 'opening') return <main aria-busy="true" className="h-full bg-background" />;
  if (state.phase === 'ended') return <Ended code={state.code} />;
  return <OpenRequest approval={approval} state={state} valueRef={valueRef} />;
}

function Ended({ code }: { code: string }) {
  const problem = finalProblem(code);
  return (
    <main className="flex h-full flex-col bg-background" data-testid="approval-ended">
      <div role="alert" className="grid flex-1 content-start gap-1.5 px-5 pt-5">
        <h1 className="text-title font-semibold text-foreground">{problem.title}</h1>
        <p className="text-sm text-ink-secondary">{problem.text}</p>
      </div>
      <footer className="flex justify-end border-t border-border px-5 py-3">
        <Button variant="outline" size="sm" data-testid="approval-close" onClick={close}>
          Close
        </Button>
      </footer>
    </main>
  );
}

interface OpenProps {
  approval: ReturnType<typeof useApproval>;
  state: Extract<ApprovalState, { phase: 'open' }>;
  valueRef: RefObject<HTMLInputElement | null>;
}

function OpenRequest({ approval, state, valueRef }: OpenProps) {
  const { view, busy, problem } = state;
  const asks = view.request.value === 'with_approval';
  const { filled, onFill } = useFilled();
  const expires = new Date(view.request.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <main className="flex h-full min-h-0 flex-col bg-background" data-testid="approval-request">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-4">
        <RequestDetails view={view}>
          {asks && (
            <ValueField
              ref={valueRef}
              voice={view.request.credential?.purpose === 'voice'}
              inFile={view.request.storage === 'plaintext'}
              disabled={busy !== null}
              onFill={onFill}
            />
          )}
        </RequestDetails>
      </div>
      <footer className="grid gap-2 border-t border-border px-5 py-3">
        {problem && (
          <p role="alert" className="text-sm text-fail" data-testid="approval-problem">
            {openProblem(problem, workerText(view.worker))}
          </p>
        )}
        <div className="flex items-center justify-end gap-2">
          <p className="mr-auto text-meta text-muted-foreground">Expires at {expires}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={busy !== null}
            data-testid="approval-decline"
            onClick={() => void approval.decline()}
          >
            Decline
          </Button>
          <Button
            size="sm"
            disabled={!approval.readable || busy !== null || (asks && !filled)}
            data-testid="approval-approve"
            onClick={() => void approval.approve()}
          >
            {busy === 'approve' ? 'Approving…' : 'Approve'}
          </Button>
        </div>
      </footer>
    </main>
  );
}
