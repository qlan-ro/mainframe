import { useEffect } from 'react';
import { View } from 'react-native';
import { SandboxHeader } from '../../components/sandbox/SandboxHeader';
import { SandboxTabBar } from '../../components/sandbox/SandboxTabBar';
import { PreviewPage } from '../../components/sandbox/PreviewPage';
import { useSandboxStore } from '../../store/sandbox';
import { MV_SANDBOX_PROJECT_ID, MV_LAUNCH_CONFIG_STATUSES } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/**
 * Tunnel-unavailable state: `PreviewPage`'s own `renderError` fires because the seeded
 * tunnel URL points at the reserved `.invalid` TLD, which always fails DNS resolution —
 * a deterministic way to trigger the real error path without mocking the component.
 */
export default function GallerySbErr() {
  useForceColorScheme('light');

  useEffect(() => {
    useSandboxStore.getState().setProcessStatuses(MV_SANDBOX_PROJECT_ID, { web: 'starting', api: 'stopped' });
    useSandboxStore.getState().setTunnelUrls(MV_SANDBOX_PROJECT_ID, { web: 'https://tunnel-offline.invalid' });
    return () => {
      useSandboxStore.getState().clearTunnelUrl(MV_SANDBOX_PROJECT_ID, 'web');
    };
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sb-err" className="flex-1 bg-mv-window-bg">
      <SandboxHeader
        configName="web"
        isPreview
        processStatus="starting"
        tunnelUrl="https://tunnel-offline.invalid"
        configs={MV_LAUNCH_CONFIG_STATUSES}
        activeConfigName="web"
        isFullscreen={false}
        onSelectConfig={() => {}}
        onRefresh={() => {}}
        onToggleFullscreen={() => {}}
        onRun={() => {}}
        onStop={() => {}}
        onRestart={() => {}}
      />
      <PreviewPage projectId={MV_SANDBOX_PROJECT_ID} configName="web" />
      <View style={{ height: 64 }} />
      <SandboxTabBar runFocused={false} consoleFocused={false} onOpenRun={() => {}} onOpenConsole={() => {}} />
    </View>
  );
}
