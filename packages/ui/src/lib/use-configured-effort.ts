import { useEffect, useState } from 'react';
import type { TuningDefaults } from './model-tuning';
import { getCliDefaults } from './api/adapters';

type ConfiguredEffort = TuningDefaults['configuredEffort'];

interface Place {
  projectId?: string;
  chatId?: string;
  worktreePath?: string;
}

/**
 * The effort a chat that chose none runs at, for the one adapter whose sessions fall back
 * to the CLI's own configuration. A changed `refresh` re-reads it, keeping the last value meanwhile.
 */
export function useConfiguredEffort(
  port: number | null,
  adapterId: string | undefined,
  { projectId, chatId, worktreePath }: Place,
  refresh: string,
): ConfiguredEffort {
  const reads = adapterId === 'codex';
  const place = JSON.stringify([port, projectId, chatId, worktreePath]);
  const [result, setResult] = useState<{ place: string; effort: ConfiguredEffort }>();
  useEffect(() => {
    if (port == null || !reads) return;
    let active = true;
    getCliDefaults(port, 'codex', projectId, chatId)
      .then(({ effort }) => active && setResult({ place, effort: effort ?? undefined }))
      .catch((error: unknown) => {
        console.warn('[model/useConfiguredEffort] read failed', error);
        if (active) setResult({ place, effort: 'unknown' });
      });
    return () => {
      active = false;
    };
  }, [place, refresh, port, reads, projectId, chatId]);
  if (!reads) return undefined;
  return result?.place === place ? result.effort : 'unknown';
}
