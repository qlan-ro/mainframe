/** Stands in for the take-over's choices until both people trust each other's device. */
import { useEffect, useRef, useState } from 'react';
import { waitingRetryDelay, type RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { DeviceCode, TrustDeviceDialog } from '../device-trust';

interface DeviceStepProps {
  refusal: RelayRefusal;
  from: string;
  trust: () => Promise<void>;
  retry: () => void;
  close: () => void;
}

/** Tries again by itself, since only the sender can end the wait. */
function useRetry(refusal: RelayRefusal, retry: () => void) {
  const waits = useRef(0);
  const latest = useRef(retry);
  useEffect(() => {
    latest.current = retry;
  });
  useEffect(() => {
    if (refusal.reason !== 'waiting-for-owner') return;
    const timer = setTimeout(() => {
      waits.current++;
      latest.current();
    }, waitingRetryDelay(waits.current));
    return () => clearTimeout(timer);
  }, [refusal]);
}

export function DeviceStep({ refusal, from, trust, retry, close }: DeviceStepProps) {
  const [checking, setChecking] = useState(false);
  useRetry(refusal, retry);
  const waiting = refusal.reason === 'waiting-for-owner';
  return (
    <>
      <div role="status" className="flex flex-col gap-3 text-sm" data-testid={`take-over-${refusal.reason}`}>
        <p>
          {waiting
            ? `Waiting for ${from} to trust your device. Ask ${from} to open this session and compare this code with you. It’s copied within a minute after that.`
            : `This session comes from a device you haven’t received anything from before. Compare a code with ${from} first.`}
        </p>
        {waiting && <DeviceCode code={refusal.code} />}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={close} data-testid="take-over-later">
          Not now
        </Button>
        {!waiting && (
          <Button onClick={() => setChecking(true)} data-testid="take-over-check-device">
            Check device…
          </Button>
        )}
      </DialogFooter>
      {checking && (
        <TrustDeviceDialog name={from} code={refusal.code} onTrust={trust} onClose={() => setChecking(false)} />
      )}
    </>
  );
}
