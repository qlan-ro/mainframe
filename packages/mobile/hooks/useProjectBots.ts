import { useEffect, useState } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { readAskableBots } from '../lib/askable-bots';

/** The bots a new session can ask. An older worker has none to name. */
export function useProjectBots(projectId: string | null) {
  const [bots, setBots] = useState<BotDirectory>();
  useEffect(() => {
    let current = true;
    readAskableBots(projectId ?? NO_PROJECT).then(
      (found) => current && setBots(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [projectId]);
  return bots;
}
