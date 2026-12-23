import { useState, useEffect, useCallback } from 'react';
import { getTunnelConfig } from '../../../../lib/api/remote-access';
import type { TunnelConfig } from '../../../../lib/api/remote-access';
import { LoadError, LoadingLine } from '../shared/LoadState';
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

  if (tunnel.loading) return <LoadingLine label="Loading the tunnel…" />;
  // A configuration already on screen outlives a failed re-read of it.
  if (tunnel.loadFailed || (config === null && configFailed)) {
    return <LoadError message="Could not load the tunnel." onRetry={retry} testId="remote-access-tunnel-retry" />;
  }
  if (config === null) return <LoadingLine label="Loading the tunnel…" />;

  return (
    <div className="flex flex-col gap-6">
      <NamedTunnelSection
        tunnel={tunnel}
        hasConfig={config.hasToken}
        savedUrl={config.url}
        onConfigSaved={(url) => setConfig({ hasToken: true, url })}
        onConfigCleared={() => setConfig({ hasToken: false, url: null })}
        onConfigReload={loadConfig}
      />

      {/* Quick tunnel — only relevant when no named config exists. With a token,
          the daemon already runs the named tunnel, and exposing a second control
          for the same underlying tunnel would be confusing. */}
      {!config.hasToken && <QuickTunnelSection tunnel={tunnel} />}
    </div>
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
