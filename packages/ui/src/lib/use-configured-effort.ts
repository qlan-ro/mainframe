import { useEffect, useState } from 'react';
import type { TuningDefaults } from './model-tuning';
import { getConfiguredEffort } from './api/adapters';

type ConfiguredEffort = TuningDefaults['configuredEffort'];

/**
 * The effort set in the CLI's own configuration, for the one adapter whose
 * sessions fall back to it. `refresh` re-reads it when it changes.
 */
export function useConfiguredEffort(
  port: number | null,
  adapterId: string | undefined,
  projectId?: string,
  chatId?: string,
  refresh = '',
): ConfiguredEffort {
  const reads = adapterId === 'codex';
  const key = JSON.stringify([port, projectId, chatId, refresh]);
  const [result, setResult] = useState<{ key: string; effort: ConfiguredEffort }>();
  useEffect(() => {
    if (port == null || !reads) return;
    let active = true;
    getConfiguredEffort(port, 'codex', projectId, chatId)
      .then((effort) => active && setResult({ key, effort: effort ?? undefined }))
      .catch((error: unknown) => console.warn('[model/useConfiguredEffort] read failed', error));
    return () => {
      active = false;
    };
  }, [key, port, reads, projectId, chatId]);
  if (!reads) return undefined;
  return result?.key === key ? result.effort : 'unknown';
}
