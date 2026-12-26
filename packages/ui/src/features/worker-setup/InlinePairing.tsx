import { useState } from 'react';
import { REGEXP_ONLY_DIGITS_AND_CHARS } from 'input-otp';
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@/components/ui/input-otp';
import { Label } from '@/components/ui/label';
import { thisComputer } from '@/lib/host/computer-name';
import { applyPairing } from '../daemon/apply-pairing';
import { INSECURE_ENDPOINT_MESSAGE } from '../daemon/endpoint-policy';
import { confirmPairing, PairingError, verifyDaemon } from '../daemon/pair-daemon';
import { useDaemonRegistry } from '../daemon/use-daemon-registry';
import { closeWorkerSetup, useSetupView } from './view';

type Phase = 'idle' | 'checking' | 'verified' | 'pairing';

function verificationError(refused: boolean) {
  return refused ? INSECURE_ENDPOINT_MESSAGE : 'No answer. Check the address and try again.';
}

export function useInlinePairing(address: string, name: string) {
  const registry = useDaemonRegistry();
  const [phase, setPhase] = useState<Phase>('idle');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const busy = phase === 'checking' || phase === 'pairing';
  const verified = phase === 'verified' || phase === 'pairing';

  function reset() {
    setPhase('idle');
    setError('');
    setCode('');
  }
  async function check() {
    setPhase('checking');
    setError('');
    const result = await verifyDaemon(address);
    setPhase(result.ok ? 'verified' : 'idle');
    if (!result.ok) setError(verificationError(result.reason === 'refused-insecure'));
  }
  async function pair() {
    const { view } = useSetupView.getState();
    setPhase('pairing');
    setError('');
    try {
      const device = await thisComputer();
      const { token } = await confirmPairing(address, code, device);
      await applyPairing({ mode: 'add', targetUrl: address, name: name.trim(), device, token, registry });
      if (useSetupView.getState().view === view) closeWorkerSetup();
    } catch (reason) {
      setPhase('verified');
      setError(
        reason instanceof PairingError
          ? reason.message
          : 'Couldn’t save the pairing. Check your keychain and try a new code.',
      );
    }
  }
  const label = verified ? 'Pair worker' : error ? 'Retry' : 'Check address';
  const next = {
    label,
    busy,
    disabled: busy || (verified && code.length !== 6),
    reason: 'Enter the six-digit code first',
    run: verified ? pair : check,
  };
  function editCode(value: string) {
    setCode(value.toUpperCase());
    setError('');
  }
  return { next, verified, busy, reset, code, error, editCode };
}

export function PairingCode({ code, editCode, busy }: ReturnType<typeof useInlinePairing>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="worker-setup-code">Pairing code</Label>
      <InputOTP
        id="worker-setup-code"
        data-testid="daemon-pair-code"
        maxLength={6}
        pattern={REGEXP_ONLY_DIGITS_AND_CHARS}
        value={code}
        onChange={editCode}
        autoFocus
        disabled={busy}
      >
        <InputOTPGroup>
          {[0, 1, 2].map((index) => (
            <InputOTPSlot key={index} index={index} />
          ))}
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          {[3, 4, 5].map((index) => (
            <InputOTPSlot key={index} index={index} />
          ))}
        </InputOTPGroup>
      </InputOTP>
    </div>
  );
}
