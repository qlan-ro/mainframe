'use client';

/**
 * What a chat inherits when it chose nothing: the adapter's saved ProviderConfig,
 * read live from the shared settings store, and the CLI's own configuration.
 *
 * Lives apart from useComposerTuning so that file keeps room for the tuning-warning
 * wiring; useProviderDefaults is still re-exported from there.
 */

import { useEffect, useMemo } from 'react';
import { pickedFolder } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import type { Chat, ProviderConfig } from '@qlan-ro/mainframe-types';
import type { TuningDefaults } from '@/lib/model-tuning';
import { useCliDefaults } from '@/lib/use-cli-defaults';
import { getProviderSettings } from '@/lib/api/settings';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { useSettingsStore } from '@/store/settings';
import { useChatExtras } from '../../runtime/chat-extras';

/**
 * Returns this adapter's ProviderConfig live from
 * the shared settings store, or undefined while loading, on error, or when the adapter
 * has no saved config. The Settings pane writes the same store optimistically on every
 * edit, so provider-default changes reflect here without a reload. Seeds the store with
 * one fetch when nothing has loaded it yet (composer mounted, dialog never opened).
 */
export function useProviderDefaults(adapterId: string | null): ProviderConfig | undefined {
  const extras = useChatExtras();
  const port = extras?.port;
  const config = useSettingsStore((s) => (adapterId != null ? s.providers[adapterId] : undefined));

  const painted = useAfterFirstPaint();
  useEffect(() => {
    if (!painted || port == null) return;
    if (Object.keys(useSettingsStore.getState().providers).length > 0) return;
    getProviderSettings(port)
      .then((data) => useSettingsStore.getState().loadProviders(data))
      .catch((err: unknown) => console.warn('[composer/useProviderDefaults] failed to load provider settings', err));
  }, [painted, port]);

  return config;
}

/** Codex reads its model and effort from its own config when a chat names none. */
export const cliConfiguresTuning = (adapterId: string | null | undefined) => adapterId === 'codex';

export type InheritedTuning = TuningDefaults & {
  /** The model the CLI runs for a chat that names none; null while it is unknown. */
  configuredModel?: string | null;
};

/** The provider defaults of `chat`, with Codex's own model and effort behind them. */
export function useTuningDefaults(port: number | null, chat: Chat | null): InheritedTuning | undefined {
  const provider = useProviderDefaults(chat?.adapterId ?? null);
  const codex = cliConfiguresTuning(chat?.adapterId);
  // A live session keeps the model it started with, whatever the provider default says since.
  const model = chat?.model || (chat?.sessionEffort === undefined ? provider?.defaultModel : undefined);
  const inheritsModel = codex && (!model || model === 'default');
  const inheritsEffort = codex && !chat.effort && !provider?.defaultEffort;
  const draft = chat?.id.startsWith('__LOCALID_');
  const cli = useCliDefaults(
    port,
    inheritsModel || inheritsEffort,
    {
      projectId: chat?.projectId,
      worktreePath: chat?.worktreePath,
      chatId: draft ? undefined : chat?.id,
      draftFolder: draft ? pickedFolder(chat!) : undefined,
    },
    model || null,
    JSON.stringify([chat?.model, chat?.processState, chat?.sessionEffort]),
  );
  const configuredModel = inheritsModel ? (cli?.model ?? null) : undefined;
  const configuredEffort = !inheritsEffort ? undefined : cli ? (cli.effort ?? undefined) : 'unknown';
  return useMemo(
    () => (inheritsModel || inheritsEffort ? { ...provider, configuredModel, configuredEffort } : provider),
    [provider, inheritsModel, inheritsEffort, configuredModel, configuredEffort],
  );
}
