import { useState } from 'react';
import type { LocalProviderStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { getHost } from '@/lib/host';
import { cn } from '@/lib/utils';
import { mfToast } from '@/lib/toast';
import type { Setup } from './use-local-setup';

const nameOf = (provider: LocalProviderStatus['provider']) => (provider === 'claude' ? 'Claude Code' : 'Codex');

type InstallProps = {
  row: LocalProviderStatus;
  api: Setup;
  canRun: boolean;
  update: (row: LocalProviderStatus) => void;
};

function problemText({ provider, installed, account }: LocalProviderStatus) {
  const name = nameOf(provider);
  if (!installed) return `${name} isn’t on this Mac yet. Its settings appear once it is installed.`;
  if (account === 'unknown') return `Couldn’t check whether ${name} is signed in.`;
  return `${name} is installed, but it isn’t signed in on this Mac.`;
}

export function InstallRow({ checkAgain, ...props }: InstallProps & { checkAgain?: () => void }) {
  const { provider, run, blocked, installed, account, version } = props.row;
  const running = run?.state === 'running';
  const notice =
    run?.error ??
    blocked ??
    (running ? (run.step === 'sign-in' ? 'Finish signing in through your browser' : 'Installing…') : undefined);
  const needsSignIn = installed && account === 'signed-out';
  const state = !installed ? 'Not installed' : needsSignIn ? 'Needs sign-in' : 'Installed';
  const action = <SetupAction {...props} />;
  if (checkAgain)
    return (
      <>
        <p role="status" className="wrap-anywhere">
          {notice ?? problemText(props.row)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {action}
          {!running && (
            <Button data-testid={'settings-' + provider + '-check-setup'} variant="ghost" onClick={checkAgain}>
              Check again
            </Button>
          )}
        </div>
      </>
    );
  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium">{nameOf(provider)}</p>
        <p
          role="status"
          className={cn('text-meta wrap-anywhere', needsSignIn && !notice ? 'text-warning' : 'text-muted-foreground')}
        >
          {notice ?? [state, installed && version].filter(Boolean).join(' · ')}
        </p>
      </div>
      {action}
    </div>
  );
}

function SetupAction({ row, api, canRun, update }: InstallProps) {
  const [busy, setBusy] = useState(false);
  const { provider, run, installed, blocked } = row;
  const running = run?.state === 'running';
  const cancel = running && run.step === 'sign-in';
  const signInUrl = cancel ? run.signInUrl : undefined;
  const action = cancel ? api.cancelSignIn : installed ? api.signIn : api.install;
  const label = cancel ? 'Cancel sign-in' : running ? 'Installing…' : installed ? 'Sign in…' : 'Install';
  const start = async () => {
    setBusy(true);
    try {
      update(await action(provider));
    } catch {
      mfToast.error('Couldn’t complete setup. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return blocked || !canRun ? (
    <Button
      data-testid={'provider-docs-' + provider}
      variant="outline"
      onClick={() => void getHost().shell.openExternal(row.docsUrl)}
    >
      Setup instructions
    </Button>
  ) : (
    <>
      {signInUrl && (
        <Button
          data-testid={'provider-open-sign-in-' + provider}
          variant="outline"
          size="xs"
          onClick={() => void getHost().shell.openExternal(signInUrl)}
        >
          Open sign-in page
        </Button>
      )}
      <Button
        data-testid={'provider-setup-' + provider}
        disabled={busy || (running && !cancel)}
        onClick={() => void start()}
      >
        {label}
      </Button>
    </>
  );
}
