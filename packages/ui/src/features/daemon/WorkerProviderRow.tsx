import { FadeLabel } from '@/components/ui/fade-label';
import type { WorkerProvider, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { PROVIDER_NAMES } from './worker-providers';
import type { WorkerProvidersState } from './use-worker-providers';

function describe(status: WorkerProviderStatus | undefined, checking: boolean) {
  if (!status) return { text: checking ? 'Checking…' : 'Not checked', tone: 'text-muted-foreground' };
  if (!status.installed) return { text: 'Not installed', tone: 'text-muted-foreground' };
  const version = status.version ? ` · ${status.version}` : '';
  if (status.account === 'signed-in') return { text: 'Ready' + version, tone: 'text-success' };
  if (status.account === 'signed-out') return { text: 'Needs sign-in' + version, tone: 'text-warning' };
  return { text: 'Couldn’t confirm sign-in' + version, tone: 'text-warning' };
}

function RowAction({ provider, state }: { provider: WorkerProvider; state: WorkerProvidersState }) {
  const status = state.statuses[provider];
  const others = state.installing
    ? `Installing ${PROVIDER_NAMES[state.installing]}`
    : state.checking
      ? 'Checking the providers'
      : undefined;
  const testId = `worker-providers-${provider}-action`;
  if (!status || !state.selected[provider]) return null;
  if (!status.installed)
    return (
      <Button
        data-testid={testId}
        disabledReason={others}
        busy={state.installing === provider}
        onClick={() => void state.install(provider)}
      >
        Install
      </Button>
    );
  const again = status.account === 'signed-in';
  return (
    <Button
      variant={again ? 'ghost' : 'default'}
      data-testid={testId}
      disabledReason={state.signIn?.provider === provider ? 'The sign-in is open below' : others}
      onClick={() => void state.start(provider)}
    >
      {again ? 'Sign in again' : 'Sign in'}
    </Button>
  );
}

interface Props {
  provider: WorkerProvider;
  state: WorkerProvidersState;
  /** The provider was chosen earlier, so there is nothing to select here. */
  fixed?: boolean;
}

export function WorkerProviderRow({ provider, state, fixed }: Props) {
  const { text, tone } = describe(state.statuses[provider], state.checking);
  const id = `worker-provider-${provider}`;
  return (
    <div data-testid={`worker-providers-${provider}`} className="flex min-w-0 items-center gap-3 py-2">
      {!fixed && (
        <Checkbox
          id={id}
          data-testid={`worker-providers-${provider}-select`}
          checked={state.selected[provider]}
          onCheckedChange={() => state.toggle(provider)}
        />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        {fixed ? (
          <span className="font-medium">{PROVIDER_NAMES[provider]}</span>
        ) : (
          <Label htmlFor={id}>{PROVIDER_NAMES[provider]}</Label>
        )}
        <FadeLabel data-testid={`worker-providers-${provider}-status`} className={cn('text-meta', tone)}>
          {text}
        </FadeLabel>
      </span>
      <RowAction provider={provider} state={state} />
    </div>
  );
}
