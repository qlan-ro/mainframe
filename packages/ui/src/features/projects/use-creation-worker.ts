import { useEffect, useState } from 'react';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';

export function useCreationWorker(close: () => void) {
  const [daemon] = useState(() => getActiveDaemon().id);
  useEffect(
    () =>
      subscribeActiveDaemon((target) => {
        if (target.id !== daemon) close();
      }),
    [daemon, close],
  );
  return daemon;
}
