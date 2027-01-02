import { useEffect, useRef, useState } from 'react';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { closePairingAddress, generatePairingCode, pairingComplete } from '@/lib/api/remote-access';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { UseTunnelStatusResult } from './use-tunnel-status';

const CHECK_MS = 2000;
/** A code works for five minutes. The next one comes a little earlier. */
const RENEW_MS = 290_000;
const checkSoon = () => new Promise((resolve) => setTimeout(resolve, CHECK_MS));

interface Follow {
  port: number;
  show: (code: string) => void;
  gone: () => boolean;
}

/** Shows one code after the other until a device used one. False when the pairing ended first. */
async function followCodes({ port, show, gone }: Follow) {
  while (!gone()) {
    const renewAt = Date.now() + RENEW_MS;
    const { pairingCode } = await generatePairingCode(getActiveDaemon());
    if (gone()) return false;
    show(pairingCode);
    while (Date.now() < renewAt) {
      await checkSoon();
      if (gone()) return false;
      if (await pairingComplete(port, pairingCode).catch(() => false)) return !gone();
    }
  }
  return false;
}

/** The worker whose address this pairing opened. Leaving the page closes that address. */
function useOpenedAddress() {
  const opened = useRef<DaemonTarget | null>(null);
  useEffect(() => {
    const close = () => {
      const worker = opened.current;
      opened.current = null;
      if (worker) closePairingAddress(worker).catch((err) => console.warn('[settings/pairing] close failed', err));
    };
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, []);
  return opened;
}

export function usePairing(port: number, tunnel: UseTunnelStatusResult, onPaired: () => void) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState<string>();
  const [error, setError] = useState<string>();
  const [paired, setPaired] = useState(false);
  const opened = useOpenedAddress();
  const { state, running, errorMsg, start, stop, refresh } = tunnel;

  function end(reason?: string) {
    setOpen(false);
    setCode(undefined);
    setError(reason);
    if (opened.current) void stop({ pairing: true });
    opened.current = null;
  }
  function begin() {
    setPaired(false);
    setError(undefined);
    setOpen(true);
    if (running) return;
    opened.current = getActiveDaemon();
    void start({ pairing: true });
  }
  const live = useRef({ end, refresh, onPaired });
  useEffect(() => {
    live.current = { end, refresh, onPaired };
  });

  useEffect(() => {
    if (open && !running) live.current.end(errorMsg ? 'Couldn’t open the address: ' + errorMsg : 'The address closed');
  }, [open, running, errorMsg]);

  const ready = open && state === 'ready';
  useEffect(() => {
    if (!ready) return;
    let left = false;
    followCodes({ port, show: setCode, gone: () => left }).then(
      (complete) => {
        if (!complete) return;
        // The daemon keeps the address for the new device, so nothing is left to close.
        opened.current = null;
        setPaired(true);
        setOpen(false);
        setCode(undefined);
        live.current.onPaired();
        void live.current.refresh();
      },
      () => !left && live.current.end('Couldn’t make a pairing code'),
    );
    return () => {
      left = true;
    };
  }, [ready, port, opened]);

  return { open, code: ready ? code : undefined, error, paired, begin, cancel: () => end() };
}
