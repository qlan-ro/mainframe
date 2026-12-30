import { useEffect, useState } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { getProjectBots } from '../lib/api';

/** The bots of a new session's project. An older worker has none to name. */
export function useProjectBots(projectId: string | null) {
  const [bots, setBots] = useState<BotDirectory>();
  useEffect(() => {
    if (!projectId) return;
    let current = true;
    getProjectBots(projectId).then(
      (found) => current && setBots(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [projectId]);
  return bots;
}
