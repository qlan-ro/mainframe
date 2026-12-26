import { useEffect } from 'react';
import { View } from 'react-native';
import { SandboxHeader } from '../../components/sandbox/SandboxHeader';
import { SandboxTabBar } from '../../components/sandbox/SandboxTabBar';
import { ConsolePage } from '../../components/sandbox/ConsolePage';
import { useSandboxStore } from '../../store/sandbox';
import { MV_SANDBOX_PROJECT_ID, MV_LAUNCH_CONFIG_STATUSES, MV_SANDBOX_LOGS } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/** Console page for the `api` config, seeded with the artboard's log lines. */
export default function GallerySbConsole() {
  useForceColorScheme('light');

  useEffect(() => {
    useSandboxStore.getState().setProcessStatuses(MV_SANDBOX_PROJECT_ID, { web: 'running', api: 'running' });
    for (const entry of MV_SANDBOX_LOGS) {
      useSandboxStore.getState().appendLog(MV_SANDBOX_PROJECT_ID, 'api', { ...entry, text: entry.text + '\n' });
    }
    return () => {
      useSandboxStore.getState().clearLogs(MV_SANDBOX_PROJECT_ID, 'api');
    };
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-sb-console" className="flex-1 bg-mv-window-bg">
      <SandboxHeader
        configName="api"
        isPreview={false}
        processStatus="running"
        tunnelUrl={null}
        configs={MV_LAUNCH_CONFIG_STATUSES}
        activeConfigName="api"
        isFullscreen={false}
        onSelectConfig={() => {}}
        onRefresh={() => {}}
        onToggleFullscreen={() => {}}
        onRun={() => {}}
        onStop={() => {}}
        onRestart={() => {}}
      />
      <ConsolePage scope={MV_SANDBOX_PROJECT_ID} configName="api" />
      <View style={{ height: 64 }} />
      <SandboxTabBar runFocused={false} consoleFocused onOpenRun={() => {}} onOpenConsole={() => {}} />
    </View>
  );
}
