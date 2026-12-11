import { useEffect, useMemo, useState } from 'react';
import type { Chat, CliDefaults } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from '../../../lib/api';
import type { TuningDefaults } from '../../../lib/model-tuning';
import { useProviderSettingsStore } from '../../../store/provider-settings';

export type InheritedTuning = TuningDefaults & {
  /** The model the CLI runs for a chat that names none; null while it is unknown. */
  configuredModel?: string | null;
};

const inherits = (model: string | undefined) => !model || model === 'default';

/**
 * What a chat inherits when it chose nothing: its provider settings and, for
 * Codex, the model and effort of the CLI's own configuration. `projectId`
 * places a draft, which has no chat id yet.
 */
export function useTuningDefaults(
  chat: Partial<Chat> | undefined,
  projectId: string | undefined,
): InheritedTuning | undefined {
  const { adapterId, id: chatId, worktreePath, processState } = chat ?? {};
  const provider = useProviderSettingsStore((s) => (adapterId ? s.settings[adapterId] : undefined));
  const codex = adapterId === 'codex';
  const live = chat?.sessionEffort !== undefined;
  // A live session keeps the model it started with, whatever the provider default says since.
  const inheritsModel = codex && inherits(chat?.model || (live ? undefined : provider?.defaultModel));
  const inheritsEffort = codex && !chat?.effort && !provider?.defaultEffort;
  const reads = inheritsModel || inheritsEffort;
  const place = JSON.stringify([projectId, chatId, worktreePath]);
  const refresh = JSON.stringify([chat?.model, processState, chat?.sessionEffort]);
  const [result, setResult] = useState<{ place: string; cli: CliDefaults | null }>();

  useEffect(() => {
    if (!reads) return;
    let live = true;
    getCliDefaults('codex', projectId, chatId)
      .then((cli) => live && setResult({ place, cli }))
      .catch((err) => {
        console.warn('[composer] CLI defaults failed:', err);
        if (live) setResult({ place, cli: null });
      });
    return () => {
      live = false;
    };
  }, [reads, place, refresh, projectId, chatId]);

  const cli = result?.place === place ? result.cli : null;
  const configuredModel = inheritsModel ? (cli?.model ?? null) : undefined;
  const configuredEffort = !inheritsEffort ? undefined : cli ? (cli.effort ?? undefined) : 'unknown';
  return useMemo(
    () => (reads ? { ...provider, configuredModel, configuredEffort } : provider),
    [reads, provider, configuredModel, configuredEffort],
  );
}
