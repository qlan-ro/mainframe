import { useEffect, useState } from 'react';
import type { CliDefaults } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from './api/adapters';

interface Place {
  projectId?: string;
  chatId?: string;
  worktreePath?: string;
}

/**
 * What a Codex chat runs at when it leaves its model or effort to the CLI; null while that is
 * unknown. A changed `refresh` re-reads it, keeping the last answer meanwhile.
 */
export function useCliDefaults(
  port: number | null,
  reads: boolean,
  { projectId, chatId, worktreePath }: Place,
  refresh: string,
): CliDefaults | null {
  const place = JSON.stringify([port, projectId, chatId, worktreePath]);
  const [result, setResult] = useState<{ place: string; cli: CliDefaults | null }>();
  useEffect(() => {
    if (port == null || !reads) return;
    let active = true;
    getCliDefaults(port, 'codex', projectId, chatId)
      .then((cli) => active && setResult({ place, cli }))
      .catch((error: unknown) => {
        console.warn('[model/useCliDefaults] read failed', error);
        if (active) setResult({ place, cli: null });
      });
    return () => {
      active = false;
    };
  }, [place, refresh, port, reads, projectId, chatId]);
  return result?.place === place ? result.cli : null;
}
