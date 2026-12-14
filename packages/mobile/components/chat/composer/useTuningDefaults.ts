import { useEffect, useMemo, useState } from 'react';
import type { Chat, CliDefaults } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from '../../../lib/api';
import type { TuningDefaults } from '../../../lib/model-tuning';
import { useProviderSettingsStore } from '../../../store/provider-settings';

export type InheritedTuning = TuningDefaults & {
  /** The model a chat that names none runs: null while it is unknown, absent when the settings decide it. */
  configuredModel?: string | null;
};

const inherits = (model: string | undefined) => !model || model === 'default';

/**
 * What a chat inherits when it chose nothing: its provider settings, the model its
 * live session holds and, for Codex, the model and effort of the CLI's own
 * configuration. `projectId` places a draft, which has no chat id yet; a new
 * `acknowledged` re-reads them once the daemon has applied a model switch.
 */
export function useTuningDefaults(
  chat: Partial<Chat> | undefined,
  projectId: string | undefined,
  acknowledged = 0,
): InheritedTuning | undefined {
  const { adapterId, id: chatId, worktreePath, processState } = chat ?? {};
  const provider = useProviderSettingsStore((s) => (adapterId ? s.settings[adapterId] : undefined));
  const codex = adapterId === 'codex';
  // A live session keeps the model it started with, whatever the provider default says since.
  const held = inherits(chat?.model) && chat?.sessionEffort !== undefined;
  const inheritsModel = held || (codex && inherits(chat?.model || provider?.defaultModel));
  const inheritsEffort = codex && !chat?.effort && !provider?.defaultEffort;
  const reads = inheritsModel || inheritsEffort;
  const place = JSON.stringify([adapterId, projectId, chatId, worktreePath]);
  const refresh = JSON.stringify([chat?.model, processState, chat?.sessionEffort, acknowledged]);
  const [result, setResult] = useState<{ place: string; cli: CliDefaults | null }>();

  useEffect(() => {
    if (!reads || !adapterId) return;
    let live = true;
    getCliDefaults(adapterId, projectId, chatId)
      .then((cli) => live && setResult({ place, cli }))
      .catch((err) => {
        console.warn('[composer] CLI defaults failed:', err);
        if (live) setResult({ place, cli: null });
      });
    return () => {
      live = false;
    };
  }, [reads, adapterId, place, refresh, projectId, chatId]);

  const cli = result?.place === place ? result.cli : null;
  // Only Codex reports the model its CLI chooses; another provider's null is the catalog default.
  const chosenByCli = codex || !cli ? null : undefined;
  const configuredModel = inheritsModel ? (cli?.model ?? chosenByCli) : undefined;
  const defaultModel = held ? undefined : provider?.defaultModel;
  const configuredEffort = !inheritsEffort ? undefined : cli ? (cli.effort ?? undefined) : 'unknown';
  return useMemo(
    () => (reads ? { ...provider, defaultModel, configuredModel, configuredEffort } : provider),
    [reads, provider, defaultModel, configuredModel, configuredEffort],
  );
}
