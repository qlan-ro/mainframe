import { useEffect, useState } from 'react';
import type { ComputerHelperStatus } from '@qlan-ro/mainframe-types';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { useHost } from '@/lib/host';

/** The helper this app starts. `unsupported` for another worker, whose own Mac starts its helper. */
export function useHelperApp(): ComputerHelperStatus {
  const helper = useHost().computerHelper;
  const isLocal = useDaemonIsLocal();
  const [status, setStatus] = useState<ComputerHelperStatus>('unsupported');

  useEffect(() => {
    if (!isLocal) return;
    let current = true;
    let heard = false;
    const listening = helper.onStatus((next) => {
      heard = true;
      if (current) setStatus(next);
    });
    listening
      .then(() => helper.status())
      .then((first) => {
        if (current && !heard) setStatus(first);
      })
      .catch((error: unknown) => console.warn('[computer-use] could not read the helper status', error));
    return () => {
      current = false;
      void listening.then((stop) => stop()).catch(() => {});
    };
  }, [helper, isLocal]);

  return isLocal ? status : 'unsupported';
}
