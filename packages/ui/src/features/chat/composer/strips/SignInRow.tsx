/** A chat whose agent is signed out: signing in here sends it on. */
import { useEffect, useRef } from 'react';
import { providerName } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import type { LocalProviderStatus } from '@qlan-ro/mainframe-types';
import { CircleAlertIcon } from 'lucide-react';
import { useLocalSetup } from '@/features/provider-setup/use-local-setup';
import { continueChat } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { getHost } from '@/lib/host';
import type { StoppedChat } from './StoppedRow';
import { StopAction, StopRow, useStopRequest } from './StopRow';

const FAILED = 'Couldn’t continue';

function signInLine(name: string, row: LocalProviderStatus | undefined, here: boolean): string {
  const { label, kind } = getActiveDaemon();
  if (!here) return `Sign in to ${name} ${kind === 'local' ? 'in a terminal' : `on ${label}`}, then continue`;
  const run = row?.run;
  if (run?.state === 'running') return 'Finish signing in through your browser';
  if (run?.state === 'failed' && run.error) return run.error;
  return row?.account === 'signed-in' ? `${name} was signed out` : 'Continues once you sign in';
}

export function SignInRow({ chat, port }: StoppedChat) {
  const { setup, rows, failed, update } = useLocalSetup();
  const { busy, run } = useStopRequest();
  /** Whether this row started the sign-in under way, so its end sends the chat on. */
  const asked = useRef(false);
  const row = rows.find(({ provider }) => provider === chat.adapterId);
  const name = providerName(chat.adapterId);
  const checking = getActiveDaemon().kind === 'local' && !setup && !failed;
  const here = !!setup?.canRun && !!row?.installed && !row.blocked;
  const state = row?.run?.state;
  const signingIn = here && state === 'running';
  const url = signingIn ? row.run?.signInUrl : undefined;

  useEffect(() => {
    if (!asked.current || !state || state === 'running') return;
    asked.current = false;
    if (state === 'succeeded') run(continueChat(port, chat.id), FAILED);
  });

  const step = async (cancel: boolean) => {
    if (!setup || !row) return;
    const status = await (cancel ? setup.api.cancelSignIn : setup.api.signIn)(row.provider);
    asked.current = !cancel;
    update(status);
  };
  return (
    <StopRow
      testId="composer-signed-out"
      icon={CircleAlertIcon}
      line={checking ? `${name} is signed out` : signInLine(name, row, here)}
    >
      {url && (
        <StopAction
          testId="composer-signed-out-page"
          busy={false}
          onClick={() => void getHost().shell.openExternal(url)}
        >
          Open sign-in page
        </StopAction>
      )}
      {signingIn && (
        <StopAction
          testId="composer-signed-out-cancel"
          busy={busy}
          onClick={() => run(step(true), 'Couldn’t cancel the sign-in')}
        >
          Cancel sign-in
        </StopAction>
      )}
      {!checking && !signingIn && (!here || row?.account === 'signed-in') && (
        <StopAction
          testId="composer-signed-out-continue"
          busy={busy}
          main={!here}
          onClick={() => run(continueChat(port, chat.id), FAILED)}
        >
          Continue
        </StopAction>
      )}
      {here && !signingIn && (
        <StopAction
          testId="composer-signed-out-sign-in"
          busy={busy}
          main
          onClick={() => run(step(false), 'Couldn’t start the sign-in')}
        >
          Sign in
        </StopAction>
      )}
    </StopRow>
  );
}
