import { useEffect } from 'react';
import { View } from 'react-native';
import { SandboxHeader } from '../../components/sandbox/SandboxHeader';
import { PreviewPage } from '../../components/sandbox/PreviewPage';
import { LaunchConfigSheet } from '../../components/sandbox/LaunchConfigSheet';
import { useSandboxStore } from '../../store/sandbox';
import {
  MV_SANDBOX_PROJECT_ID,
  MV_LAUNCH_CONFIGS,
  MV_LAUNCH_CONFIG_STATUSES,
  MV_PREVIEW_DATA_URL,
  MV_PREVIEW_DISPLAY_URL,
} from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/** `LaunchConfigSheet` open over the running preview, mirroring `VLaunchSheet`. */
export default function GallerySbLaunch() {
  useForceColorScheme('light');

  useEffect(() => {
    useSandboxStore.getState().setProcessStatuses(MV_SANDBOX_PROJECT_ID, { web: 'running', api: 'stopped' });
    useSandboxStore.getState().setTunnelUrls(MV_SANDBOX_PROJECT_ID, { web: MV_PREVIEW_DATA_URL });
    return () => {
      useSandboxStore.getState().clearTunnelUrl(MV_SANDBOX_PROJECT_ID, 'web');
    };
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sb-launch" className="flex-1 bg-mv-window-bg">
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
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <PreviewPage projectId={MV_SANDBOX_PROJECT_ID} configName="web" />
      </View>
      <LaunchConfigSheet
        projectId={MV_SANDBOX_PROJECT_ID}
        configs={MV_LAUNCH_CONFIGS}
        visible
        onClose={() => {}}
        onRun={() => {}}
        onStop={() => {}}
        onRestart={() => {}}
      />
    </View>
  );
}
