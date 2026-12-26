import { StateRow } from '@/features/shared/StateRow';
import { useState, useEffect, useCallback } from 'react';
import { getTunnelConfig } from '../../../../lib/api/remote-access';
import type { TunnelConfig } from '../../../../lib/api/remote-access';
import { NamedTunnelSection } from './NamedTunnelSection';
import { QuickTunnelSection } from './QuickTunnelSection';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface TunnelControlProps {
  port: number;
  tunnel: UseTunnelStatusResult;
}

export function TunnelControl({ port, tunnel }: TunnelControlProps): React.ReactElement {
  const { config, setConfig, configFailed, loadConfig } = useTunnelConfig(port);

  const retry = useCallback(() => {
    void loadConfig();
    void tunnel.reload();
  }, [loadConfig, tunnel]);

  if (tunnel.loading) return <StateRow state="loading" message="Loading the tunnel…" />;
  // A configuration already on screen outlives a failed re-read of it.
  if (tunnel.loadFailed || (config === null && configFailed)) {
    return (
      <StateRow
        state="failed"
        message="Couldn’t load the tunnel"
        reason="Mainframe didn’t answer"
        onRetry={retry}
        testId="remote-access-tunnel-retry"
      />
    );
  }
  if (config === null) return <StateRow state="loading" message="Loading the tunnel…" />;

  return (
    <>
      {/* With a token, the daemon already runs the named tunnel, and exposing a second control
          for the same underlying tunnel would be confusing. */}
      {!config.hasToken && <QuickTunnelSection tunnel={tunnel} />}
      <NamedTunnelSection
        tunnel={tunnel}
        hasConfig={config.hasToken}
        savedUrl={config.url}
        onConfigSaved={(url) => setConfig({ hasToken: true, url })}
        onConfigCleared={() => setConfig({ hasToken: false, url: null })}
        onConfigReload={loadConfig}
      />
    </>
  );
}

function useTunnelConfig(port: number) {
  const [config, setConfig] = useState<TunnelConfig | null>(null);
  const [configFailed, setConfigFailed] = useState(false);

  const loadConfig = useCallback(
    () =>
      getTunnelConfig(port)
        .then((loaded) => {
          setConfig(loaded);
          setConfigFailed(false);
        })
        .catch((err) => {
          console.warn('[settings/TunnelControl] failed to load tunnel config', err);
          setConfigFailed(true);
        }),
    [port],
  );

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  return { config, setConfig, configFailed, loadConfig };
}
