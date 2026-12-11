'use client';

/**
 * What a chat inherits when it chose nothing: the adapter's saved ProviderConfig,
 * read live from the shared settings store, and the CLI's own configured effort.
 *
 * Lives apart from useComposerTuning so that file keeps room for the tuning-warning
 * wiring; useProviderDefaults is still re-exported from there.
 */

import { useEffect, useMemo } from 'react';
import type { Chat, ProviderConfig } from '@qlan-ro/mainframe-types';
import type { TuningDefaults } from '@/lib/model-tuning';
import { useConfiguredEffort } from '@/lib/use-configured-effort';
import { getProviderSettings } from '@/lib/api/settings';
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

  useEffect(() => {
    if (port == null) return;
    if (Object.keys(useSettingsStore.getState().providers).length > 0) return;
    getProviderSettings(port)
      .then((data) => useSettingsStore.getState().loadProviders(data))
      .catch((err: unknown) => console.warn('[composer/useProviderDefaults] failed to load provider settings', err));
  }, [port]);

  return config;
}

/** The provider defaults of `chat`, with the CLI's configured effort behind them. */
export function useTuningDefaults(port: number | null, chat: Chat | null): TuningDefaults | undefined {
  const provider = useProviderDefaults(chat?.adapterId ?? null);
  const chosen = chat?.effort ?? provider?.defaultEffort;
  const draft = chat?.id.startsWith('__LOCALID_');
  const configuredEffort = useConfiguredEffort(
    port,
    chosen ? undefined : chat?.adapterId,
    { projectId: chat?.projectId, chatId: draft ? undefined : chat?.id, worktreePath: chat?.worktreePath },
    JSON.stringify([chat?.model, chat?.processState]),
  );
  return useMemo(() => (configuredEffort ? { ...provider, configuredEffort } : provider), [provider, configuredEffort]);
}
