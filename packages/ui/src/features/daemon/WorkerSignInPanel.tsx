import { Button } from '@/components/ui/button';
import { TerminalInstance } from '@/features/terminal/TerminalInstance';
import type { WorkerProvidersState } from './use-worker-providers';
import { PROVIDER_NAMES } from './worker-providers';

/** The provider's own sign-in, in a terminal on the worker. */
export function WorkerSignInPanel({ state, label }: { state: WorkerProvidersState; label: string }) {
  const { signIn } = state;
  if (!signIn) return null;
  return (
    <section data-testid="worker-providers-sign-in" className="flex min-w-0 flex-col gap-2">
      <p className="text-sm">
        Sign in to {PROVIDER_NAMES[signIn.provider]} on {label}. Follow the prompts and finish in your browser. The
        sign-in stays on the worker; Mainframe doesn’t read this terminal.
      </p>
      <div className="h-56 min-h-0 overflow-hidden rounded-md border">
        <TerminalInstance terminalId={signIn.terminalId} visible />
      </div>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="worker-providers-sign-in-cancel"
          onClick={state.cancel}
        >
          Close terminal
        </Button>
        <Button type="button" size="sm" data-testid="worker-providers-sign-in-check" onClick={state.finish}>
          {signIn.exited ? 'Check sign-in' : 'I’ve signed in'}
        </Button>
      </div>
    </section>
  );
}
