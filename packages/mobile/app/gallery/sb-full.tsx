import { useEffect } from 'react';
import { View } from 'react-native';
import { PreviewPage } from '../../components/sandbox/PreviewPage';
import { SandboxTabBar } from '../../components/sandbox/SandboxTabBar';
import { useSandboxStore } from '../../store/sandbox';
import { MV_SANDBOX_PROJECT_ID, MV_PREVIEW_DATA_URL } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/** Fullscreen preview: `SandboxHeader` hidden, `PreviewPage` in `isFullscreen` mode, edge to edge. */
export default function GallerySbFull() {
  useForceColorScheme('light');

  useEffect(() => {
    useSandboxStore.getState().setProcessStatuses(MV_SANDBOX_PROJECT_ID, { web: 'running' });
    useSandboxStore.getState().setTunnelUrls(MV_SANDBOX_PROJECT_ID, { web: MV_PREVIEW_DATA_URL });
    return () => {
      useSandboxStore.getState().clearTunnelUrl(MV_SANDBOX_PROJECT_ID, 'web');
    };
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sb-full" className="flex-1 bg-mv-content">
      <PreviewPage projectId={MV_SANDBOX_PROJECT_ID} configName="web" isFullscreen />
      <SandboxTabBar runFocused={false} consoleFocused={false} onOpenRun={() => {}} onOpenConsole={() => {}} />
    </View>
  );
}
