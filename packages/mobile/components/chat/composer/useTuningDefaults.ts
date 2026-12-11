import { useEffect, useMemo, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { getConfiguredEffort } from '../../../lib/api';
import type { TuningDefaults } from '../../../lib/model-tuning';
import { useProviderSettingsStore } from '../../../store/provider-settings';

type ConfiguredEffort = TuningDefaults['configuredEffort'];

/**
 * What a chat inherits when it chose nothing: its provider settings and, for
 * Codex, the effort in the CLI's own configuration. `projectId` places a draft,
 * which has no chat id yet.
 */
export function useTuningDefaults(
  chat: Partial<Chat> | undefined,
  projectId: string | undefined,
): TuningDefaults | undefined {
  const { adapterId, id: chatId, worktreePath } = chat ?? {};
  const provider = useProviderSettingsStore((s) => (adapterId ? s.settings[adapterId] : undefined));
  const reads = adapterId === 'codex' && !chat?.effort && !provider?.defaultEffort;
  const key = JSON.stringify([projectId, chatId, worktreePath]);
  const [result, setResult] = useState<{ key: string; effort: ConfiguredEffort }>();

  useEffect(() => {
    if (!reads) return;
    let live = true;
    getConfiguredEffort('codex', projectId, chatId)
      .then((effort) => live && setResult({ key, effort: effort ?? undefined }))
      .catch((err) => console.warn('[composer] configured effort failed:', err));
    return () => {
      live = false;
    };
  }, [reads, key, projectId, chatId]);

  const configuredEffort = !reads ? undefined : result?.key === key ? result.effort : 'unknown';
  return useMemo(() => (configuredEffort ? { ...provider, configuredEffort } : provider), [provider, configuredEffort]);
}
