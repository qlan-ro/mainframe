/**
 * Step bodies and footer rows for the pairing dialog.
 */
import { ShieldIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldMessage } from '@/components/ui/field-feedback';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { INSECURE_ENDPOINT_MESSAGE } from './endpoint-policy';
import { NoticeCard, type UrlPhase } from './pairing-shared';
import { PairingCodeInput } from './PairingCodeInput';

export interface Step0BodyProps {
  url: string;
  phase: UrlPhase;
  version?: string;
  onUrlChange: (v: string) => void;
  onVerify: () => void;
}

const URL_PROBLEMS: Partial<Record<UrlPhase, { testId: string; text: string }>> = {
  unreachable: {
    testId: 'daemon-add-unreachable',
    text: 'Couldn’t reach this address. Check it, and check that the worker is on.',
  },
  refused: { testId: 'daemon-add-insecure', text: INSECURE_ENDPOINT_MESSAGE },
};

export function Step0Body({ url, phase, version, onUrlChange, onVerify }: Step0BodyProps) {
  const problem = URL_PROBLEMS[phase];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5" data-testid={problem?.testId}>
        <Label htmlFor="daemon-add-url">Server URL</Label>
        <Input
          id="daemon-add-url"
          data-testid="daemon-add-url"
          type="url"
          value={url}
          placeholder="https://worker.example.com"
          onChange={(e) => onUrlChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && url.trim()) onVerify();
          }}
          disabled={phase === 'verifying'}
          help="Enter the worker’s HTTPS address. If you use a tunnel, choose its permanent URL in Connections."
          error={problem?.text}
        />
      </div>

      {phase === 'reachable' && (
        <NoticeCard testId="daemon-add-reachable">
          The server answered{version != null && `. It runs Mainframe ${version}`}.
        </NoticeCard>
      )}
    </div>
  );
}

export type Step1Phase = 'idle' | 'confirming' | 'invalid' | 'done' | 'unreachable' | 'storage' | 'insecure';

export interface Step1BodyProps {
  code: string;
  /** Absent for a worker that has a name already. */
  name?: string;
  device: string;
  phase: Step1Phase;
  pairedLabel?: string;
  onCodeChange: (v: string) => void;
  onNameChange: (v: string) => void;
  onDeviceChange: (v: string) => void;
}

const PAIR_PROBLEMS: Partial<Record<Step1Phase, { testId: string; text: string }>> = {
  insecure: { testId: 'daemon-pair-insecure', text: INSECURE_ENDPOINT_MESSAGE },
  unreachable: { testId: 'daemon-pair-unreachable', text: 'Couldn’t reach the worker. Check that it is on.' },
  storage: {
    testId: 'daemon-add-storage-error',
    text: 'Paired, but couldn’t save the connection on this computer. Check Keychain access and free disk space.',
  },
};

export function Step1Body({
  code,
  name,
  device,
  phase,
  pairedLabel,
  onCodeChange,
  onNameChange,
  onDeviceChange,
}: Step1BodyProps) {
  const isInvalid = phase === 'invalid';
  const isDone = phase === 'done';
  const problem = PAIR_PROBLEMS[phase];
  const disabled = phase === 'confirming' || isDone;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="daemon-pair-code">Pairing code</Label>
        <PairingCodeInput
          id="daemon-pair-code"
          code={code}
          invalid={isInvalid}
          disabled={disabled}
          onChange={onCodeChange}
        />
        {isInvalid ? (
          <div data-testid="daemon-add-error">
            <FieldMessage error="This code didn’t work. Check it, or generate a new one." />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            On the server, open{' '}
            <strong className="font-semibold text-foreground">Connections → Generate pairing code</strong> (or{' '}
            <code className="font-mono">mainframe-daemon pair</code>). It&apos;s valid for 5 minutes.
          </p>
        )}
      </div>

      {isDone && pairedLabel != null && <NoticeCard>Paired with {pairedLabel}</NoticeCard>}

      {name !== undefined && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="daemon-add-name">Worker name (optional)</Label>
          <Input
            id="daemon-add-name"
            data-testid="daemon-add-name"
            value={name}
            maxLength={64}
            placeholder="Studio"
            onChange={(e) => onNameChange(e.target.value)}
            disabled={disabled}
          />
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="daemon-add-device">This Mac’s name on the server</Label>
        <Input
          id="daemon-add-device"
          data-testid="daemon-add-device"
          type="text"
          value={device}
          placeholder="This Mac"
          onChange={(e) => onDeviceChange(e.target.value)}
          disabled={disabled}
        />
      </div>

      {problem && (
        <div data-testid={problem.testId}>
          <FieldMessage error={problem.text} />
        </div>
      )}
    </div>
  );
}

function PairingNote() {
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <ShieldIcon className="size-3 shrink-0" />
      <span>Only pair with a server you trust.</span>
    </div>
  );
}

export interface FooterStep0Props {
  phase: UrlPhase;
  url: string;
  onCancel: () => void;
  onVerify: () => void;
  onContinue: () => void;
}

export function FooterStep0({ phase, url, onCancel, onVerify, onContinue }: FooterStep0Props) {
  const isVerifying = phase === 'verifying';

  return (
    <div className="flex w-full items-center justify-between">
      <PairingNote />
      <div className="flex items-center gap-1.5">
        <Button variant="outline" data-testid="daemon-add-cancel" onClick={onCancel}>
          Cancel
        </Button>
        {phase === 'reachable' ? (
          <Button data-testid="daemon-add-continue" onClick={onContinue}>
            Continue
          </Button>
        ) : (
          <Button
            data-testid="daemon-add-verify"
            busy={isVerifying}
            disabledReason={url.trim() ? undefined : 'Enter the address first'}
            onClick={onVerify}
          >
            {phase === 'unreachable' ? 'Try again' : 'Verify'}
          </Button>
        )}
      </div>
    </div>
  );
}

export interface FooterStep1Props {
  mode: 'add' | 'repair';
  phase: Step1Phase;
  codeReady: boolean;
  onBack: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function FooterStep1({ mode, phase, codeReady, onBack, onCancel, onConfirm }: FooterStep1Props) {
  const isConfirming = phase === 'confirming';
  const isDone = phase === 'done';
  const label = mode === 'repair' ? 'Re-pair' : 'Pair worker';

  return (
    <div className="flex w-full items-center justify-between">
      <PairingNote />
      <div className="flex items-center gap-1.5">
        {mode === 'add' ? (
          <Button variant="outline" data-testid="daemon-add-back" onClick={onBack}>
            Back
          </Button>
        ) : (
          <Button variant="outline" data-testid="daemon-add-cancel" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          data-testid="daemon-add-confirm"
          busy={isConfirming}
          disabled={isDone}
          disabledReason={codeReady || isDone ? undefined : 'Enter the 6 characters of the code first'}
          onClick={onConfirm}
        >
          {isDone ? 'Paired' : PAIR_PROBLEMS[phase] ? 'Try again' : label}
        </Button>
      </div>
    </div>
  );
}
