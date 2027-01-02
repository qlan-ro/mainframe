/**
 * GithubDeviceConnect — the device-flow half of GitHub's credential connect
 * (`GithubCredentialConnect.tsx`), rendered only once the parent has
 * confirmed a GitHub App client ID is configured; `TokenCredentialField`
 * next to it is the always-available path, never gated behind this one.
 *
 * Each poll is one daemon round trip (`mainframe-github`'s `poll_once`); this
 * component owns the interval-respecting retry loop — `pending` keeps the
 * current interval, `slow_down` adopts GitHub's new one, or adds 5 seconds when
 * GitHub names none. `unavailable` is a defensive fallback for the 501 the
 * daemon would still return if this ever mounted out of sync with the
 * parent's client-ID check. `unsaved`: GitHub agreed but the token could not be
 * stored. GitHub gives it out once, so the daemon holds it for 15 minutes and
 * the same poll saves it.
 */
import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, LogIn, Plug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getHost } from '@/lib/host';
import { isOffline, isStorageProblem } from '@/features/credentials/problems';
import { useSaveValue } from '@/features/credentials/use-save-value';
import type { GithubDeviceStart, GithubDevicePollResult } from '@/lib/api/automations';
import { ApiRequestError } from '@/lib/api/http';
import { useAutomationsStore } from '../data/use-automations-store';

export interface GithubDeviceConnectProps {
  onChange: (label: string | undefined) => void;
  testId: string;
}

const GITHUB_LABEL = 'github';
const NOT_CONFIGURED_STATUS = 501;

type Phase =
  | { kind: 'idle' }
  | { kind: 'unavailable' }
  | { kind: 'starting' }
  | { kind: 'waiting'; start: GithubDeviceStart }
  | { kind: 'unsaved'; start: GithubDeviceStart; message: string }
  | { kind: 'expired' }
  | { kind: 'denied' }
  | { kind: 'error'; message: string };

export function GithubDeviceConnect({ onChange, testId }: GithubDeviceConnectProps) {
  const gateway = useAutomationsStore((s) => s.gateway);
  const addCredential = useAutomationsStore((s) => s.addCredential);
  const { save, explain, consent } = useSaveValue();
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [copied, setCopied] = useState(false);
  const cancelled = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const expiresAt = useRef(0);
  const change = useRef(onChange);
  useLayoutEffect(() => {
    change.current = onChange;
  }, [onChange]);

  useLayoutEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
      clearTimeout(timer.current);
    };
  }, []);

  // Copy-then-open: `openExternal` reaches the system browser, where a bare anchor
  // would open inside the app — a bad place to type GitHub credentials.
  async function openVerification(userCode: string, verificationUri: string) {
    await copyCode(userCode);
    await getHost().shell.openExternal(verificationUri);
  }

  function schedulePoll(started: GithubDeviceStart, intervalSeconds: number) {
    const remaining = expiresAt.current - Date.now();
    timer.current = setTimeout(
      () => {
        if (Date.now() >= expiresAt.current) setPhase({ kind: 'expired' });
        else void poll(started, intervalSeconds);
      },
      Math.min(remaining, intervalSeconds * 1000),
    );
  }

  async function poll(started: GithubDeviceStart, intervalSeconds: number, approved = false) {
    if (cancelled.current) return;
    let result: GithubDevicePollResult;
    try {
      result = await save(() => gateway.pollGithubDeviceFlow(started.deviceCode));
    } catch (err) {
      if (cancelled.current) return;
      const dropped = isOffline(err) || (err instanceof ApiRequestError && [502, 503, 504, 530].includes(err.status));
      if (dropped && !isStorageProblem(err)) {
        if (approved) {
          setPhase({ kind: 'unsaved', start: started, message: explain(err) });
          return;
        }
        schedulePoll(started, intervalSeconds);
        return;
      }
      const message = explain(err);
      setPhase(isStorageProblem(err) ? { kind: 'unsaved', start: started, message } : { kind: 'error', message });
      return;
    }
    if (cancelled.current) return;
    switch (result.status) {
      case 'pending':
        schedulePoll(started, intervalSeconds);
        return;
      case 'slow_down':
        schedulePoll(started, result.interval ?? intervalSeconds + 5);
        return;
      case 'expired':
        setPhase({ kind: 'expired' });
        return;
      case 'denied':
        setPhase({ kind: 'denied' });
        return;
      case 'connected':
        addCredential(GITHUB_LABEL);
        change.current(GITHUB_LABEL);
        return;
      case 'error':
        setPhase({ kind: 'error', message: result.message ?? 'GitHub connect failed' });
    }
  }

  function saveAgain(started: GithubDeviceStart) {
    setPhase({ kind: 'waiting', start: started });
    void poll(started, started.interval, true);
  }

  async function start() {
    setPhase({ kind: 'starting' });
    try {
      const started = await gateway.startGithubDeviceFlow();
      if (cancelled.current) return;
      setPhase({ kind: 'waiting', start: started });
      expiresAt.current = Date.now() + started.expiresIn * 1000;
      schedulePoll(started, started.interval);
    } catch (err) {
      if (cancelled.current) return;
      if (err instanceof ApiRequestError && err.status === NOT_CONFIGURED_STATUS) {
        setPhase({ kind: 'unavailable' });
        return;
      }
      setPhase({ kind: 'error', message: explain(err) });
    }
  }

  async function copyCode(userCode: string) {
    await navigator.clipboard.writeText(userCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  if (phase.kind === 'unavailable') {
    return (
      <div
        data-testid={`${testId}-unavailable`}
        className="flex flex-col gap-1 rounded-md border-[0.5px] border-border bg-card p-2.5 text-xs text-muted-foreground"
      >
        <span className="font-medium text-foreground">Signing in with GitHub isn't available yet</span>
        <span>Use the personal access token below instead.</span>
      </div>
    );
  }

  if (phase.kind === 'waiting') {
    return (
      <div
        data-testid={`${testId}-waiting`}
        className="flex flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-card p-2.5"
      >
        <span className="text-xs text-muted-foreground">Copy this code, then approve it on GitHub:</span>
        <div className="flex items-center gap-1.5">
          <span
            data-testid={`${testId}-code`}
            className="rounded-sm bg-muted px-2 py-1 font-mono text-sm tracking-wide text-foreground"
          >
            {phase.start.userCode}
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={`${testId}-copy`}
            onClick={() => void copyCode(phase.start.userCode)}
            aria-label="Copy code"
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          </Button>
          {/* One action, not three: GitHub has no verification_uri_complete, so
              the code can't ride in the URL — copying it as we open the page is
              the closest we get to a single click. */}
          <Button
            size="xs"
            data-testid={`${testId}-open`}
            onClick={() => void openVerification(phase.start.userCode, phase.start.verificationUri)}
          >
            <ExternalLink aria-hidden />
            Copy &amp; open GitHub
          </Button>
        </div>
        <StateRow state="loading" message="Waiting for GitHub…" onRetry={null} />
        {consent}
      </div>
    );
  }

  if (phase.kind === 'unsaved') {
    const { start: started, message } = phase;
    return (
      <div className="flex flex-col gap-1.5">
        <span data-testid={`${testId}-status`}>
          <FieldMessage error={`GitHub agreed, but the sign-in isn’t saved yet. ${message}`} />
        </span>
        <Button
          variant="outline"
          data-testid={`${testId}-save-again`}
          onClick={() => saveAgain(started)}
          className="w-fit"
        >
          Save again
        </Button>
      </div>
    );
  }

  if (phase.kind === 'expired' || phase.kind === 'denied' || phase.kind === 'error') {
    const message =
      phase.kind === 'expired'
        ? 'The code expired before it was entered.'
        : phase.kind === 'denied'
          ? 'The GitHub connection was cancelled.'
          : phase.message;
    return (
      <div className="flex flex-col gap-1.5">
        <span data-testid={`${testId}-status`}>
          <FieldMessage error={message} />
        </span>
        <Button variant="outline" data-testid={`${testId}-retry`} onClick={() => void start()} className="w-fit">
          <Plug aria-hidden />
          Try again
        </Button>
      </div>
    );
  }

  // Named for what it does, not for the provider: the token field next to it
  // also connects GitHub, and two buttons reading "Connect GitHub…" left the
  // user with no way to tell them apart.
  return (
    <Button data-testid={`${testId}-connect`} onClick={() => void start()} busy={phase.kind === 'starting'}>
      <LogIn aria-hidden />
      Sign in with GitHub
    </Button>
  );
}
