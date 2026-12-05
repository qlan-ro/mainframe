import { useEffect } from 'react';
import { View } from 'react-native';
import { SandboxHeader } from '../../components/sandbox/SandboxHeader';
import { SandboxTabBar } from '../../components/sandbox/SandboxTabBar';
import { PreviewPage } from '../../components/sandbox/PreviewPage';
import { useSandboxStore } from '../../store/sandbox';
import {
  MV_SANDBOX_PROJECT_ID,
  MV_LAUNCH_CONFIG_STATUSES,
  MV_PREVIEW_DATA_URL,
  MV_PREVIEW_DISPLAY_URL,
} from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/**
 * Running preview: the store's tunnel url is intentionally non-http so `PreviewPage`'s own
 * guard renders its pre-tunnel placeholder instead of mounting a live `WebView` on a fixture URI.
 */
export default function GallerySbPreview() {
  useForceColorScheme('light');

  useEffect(() => {
    useSandboxStore.getState().setProcessStatuses(MV_SANDBOX_PROJECT_ID, { web: 'running', api: 'running' });
    useSandboxStore.getState().setTunnelUrls(MV_SANDBOX_PROJECT_ID, { web: MV_PREVIEW_DATA_URL });
    return () => {
      useSandboxStore.getState().clearTunnelUrl(MV_SANDBOX_PROJECT_ID, 'web');
    };
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sb-preview" className="flex-1 bg-mv-window-bg">
      <SandboxHeader
        configName="web"
        isPreview
        processStatus="running"
        tunnelUrl={MV_PREVIEW_DISPLAY_URL}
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
