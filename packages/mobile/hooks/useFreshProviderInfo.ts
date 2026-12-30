import { useEffect } from 'react';
import { useIsFocused } from 'expo-router';
import { useServerStatus } from '../components/daemon/status';
import { freshenProviderInfo } from '../lib/fresh-provider-info';
import { useCliUpdateStore } from '../store/cli-update';
import { useQuotaStore } from '../store/quota';
import { useServersStore } from '../store/servers';
import { useNow } from './useNow';

/** While the screen is open, the numbers and versions of the worker in use don't get old. */
export function useFreshProviderInfo() {
  const focused = useIsFocused();
  const activeId = useServersStore((s) => s.activeId);
  const connected = useServerStatus()(activeId ?? '') === 'connected';
  const quotas = useQuotaStore((s) => s.byId);
  const programs = useCliUpdateStore((s) => s.byId);
  const now = useNow();
  useEffect(() => {
    if (focused && connected) void freshenProviderInfo();
  }, [focused, connected, quotas, programs, now]);
}
