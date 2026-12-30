import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { View, StatusBar } from 'react-native';
import PagerView from 'react-native-pager-view';
import { useLocalSearchParams } from 'expo-router';
import { useUniwind } from 'uniwind';
import { SandboxHeader } from '../components/sandbox/SandboxHeader';
import { SandboxTabBar } from '../components/sandbox/SandboxTabBar';
import { PreviewPage } from '../components/sandbox/PreviewPage';
import { ConsolePage } from '../components/sandbox/ConsolePage';
import { ConsoleSheet } from '../components/sandbox/ConsoleSheet';
import { LaunchConfigSheet } from '../components/sandbox/LaunchConfigSheet';
import { LaunchListNotice } from '../components/sandbox/LaunchListNotice';
import { useLaunchActions, useLaunchConfigs } from '../components/sandbox/useLaunch';
import { useConfigStatuses } from '../components/sandbox/useConfigStatuses';
import { useSandboxStore } from '../store/sandbox';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

export default function SandboxScreen() {
  const { projectId, chatId } = useLocalSearchParams<{ projectId: string; chatId?: string }>();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const pagerRef = useRef<PagerView>(null);
  const previewRefreshRef = useRef<(() => void) | null>(null);
  const launch = useLaunchConfigs(projectId, chatId);
  const { configs: launchConfigs, scope, state: launchState, reload } = launch;
  const { start, stop, restart } = useLaunchActions(projectId, chatId);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [launchSheetVisible, setLaunchSheetVisible] = useState(false);
  const consoleVisible = useSandboxStore((s) => s.consoleVisible);
  const setConsoleVisible = useSandboxStore((s) => s.setConsoleVisible);

  // Sort: preview configs first
  const sortedConfigs = useMemo(() => {
    const preview = launchConfigs.filter((c) => c.preview);
    const nonPreview = launchConfigs.filter((c) => !c.preview);
    return [...preview, ...nonPreview];
  }, [launchConfigs]);

  // A server without a config leaves the list once stopped, which can take the last page away.
  const activeConfig = sortedConfigs[Math.min(activePageIndex, sortedConfigs.length - 1)];
  const configNames = useMemo(() => sortedConfigs.map((c) => c.name), [sortedConfigs]);

  const hasRunningProcess = useSandboxStore((s) => {
    for (const [k, status] of s.processStatuses) {
      if (k.startsWith(`${scope}:`) && (status === 'running' || status === 'starting')) {
        return true;
      }
    }
    return false;
  });

  // Per-config store lookups for the active config
  const activeTunnelUrl = useSandboxStore((s) => {
    if (!activeConfig) return null;
    return s.tunnelUrls.get(`${scope}:${activeConfig.name}`) ?? null;
  });

  const activeProcessStatus = useSandboxStore((s) => {
    if (!activeConfig) return 'stopped';
    return s.processStatuses.get(`${scope}:${activeConfig.name}`) ?? 'stopped';
  });

  // Per-config statuses for the header's segmented config switcher
  const configStatuses = useConfigStatuses(scope, configNames);

  // Auto-open launch configs when nothing is running. Reading the same list again leaves a closed sheet closed.
  const hasConfigs = launchConfigs.length > 0;
  useEffect(() => {
    if (hasConfigs && !hasRunningProcess) {
      setLaunchSheetVisible(true);
    }
  }, [hasConfigs, hasRunningProcess]);

  // Left in fullscreen, the next screen would have no status bar.
  useEffect(() => () => StatusBar.setHidden(false), []);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const entering = !prev;
      StatusBar.setHidden(entering);
      if (entering) {
        setConsoleVisible(false);
        setLaunchSheetVisible(false);
      }
      return entering;
    });
  }, [setConsoleVisible]);

  const handleRefresh = useCallback(() => {
    previewRefreshRef.current?.();
  }, []);

  const navigateToConfig = useCallback(
    (configName: string) => {
      const idx = sortedConfigs.findIndex((c) => c.name === configName);
      if (idx >= 0 && idx !== activePageIndex) {
        pagerRef.current?.setPage(idx);
      }
    },
    [sortedConfigs, activePageIndex],
  );

  const handleRun = (name = activeConfig?.name) => {
    if (!name) return;
    navigateToConfig(name);
    start(name);
  };
  const handleStop = (name = activeConfig?.name) => name && stop(name);
  const handleRestart = (name = activeConfig?.name) => name && restart(name);

  const handleToggleConsole = useCallback(() => {
    if (consoleVisible) {
      setConsoleVisible(false);
    } else {
      setLaunchSheetVisible(false);
      setConsoleVisible(true);
    }
  }, [consoleVisible, setConsoleVisible]);

  const handleOpenLaunchConfig = useCallback(() => {
    setConsoleVisible(false);
    setLaunchSheetVisible(true);
  }, [setConsoleVisible]);

  const fullscreenPreview = isFullscreen && !!activeConfig?.preview;
  // A fullscreen non-preview page has no tab bar at all — there's nothing to exit to.
  const showTabBar = !consoleVisible && !launchSheetVisible && (!isFullscreen || fullscreenPreview);

  return (
    <View style={{ flex: 1, backgroundColor: t.windowBg }}>
      <SandboxHeader
        configName={activeConfig?.name ?? 'Sandbox'}
        isPreview={activeConfig?.preview ?? false}
        processStatus={activeProcessStatus}
        tunnelUrl={activeTunnelUrl}
        configs={configStatuses}
        activeConfigName={activeConfig?.name ?? ''}
        isFullscreen={isFullscreen}
        onSelectConfig={navigateToConfig}
        onRefresh={handleRefresh}
        onToggleFullscreen={handleToggleFullscreen}
        onRun={() => handleRun()}
        onStop={() => handleStop()}
        onRestart={activeConfig?.unlisted ? undefined : () => handleRestart()}
      />

      {sortedConfigs.length > 0 ? (
        <PagerView
          ref={pagerRef}
          style={{ flex: 1 }}
          initialPage={0}
          onPageSelected={(e) => {
            const idx = e.nativeEvent.position;
            setActivePageIndex(idx);
            // Exit fullscreen when swiping to a non-preview page
            if (isFullscreen && sortedConfigs[idx] && !sortedConfigs[idx].preview) {
              setIsFullscreen(false);
              StatusBar.setHidden(false);
            }
          }}
        >
          {sortedConfigs.map((config) => (
            <View key={config.name} style={{ flex: 1 }}>
              {config.preview ? (
                <PreviewPage
                  scope={scope}
                  configName={config.name}
                  refreshRef={previewRefreshRef}
                  isFullscreen={isFullscreen}
                />
              ) : (
                <ConsolePage scope={scope} configName={config.name} />
              )}
            </View>
          ))}
        </PagerView>
      ) : (
        <LaunchListNotice state={launchState} onRetry={reload} />
      )}

      {/* Floating tab bar — [Run, Console], or [Console, Exit] over a fullscreen preview */}
      {showTabBar && (
        <SandboxTabBar
          fullscreen={fullscreenPreview}
          runFocused={launchSheetVisible}
          consoleFocused={consoleVisible}
          onOpenRun={handleOpenLaunchConfig}
          onOpenConsole={handleToggleConsole}
          onExitFullscreen={handleToggleFullscreen}
        />
      )}

      {/* ConsoleSheet — available on all pages */}
      <ConsoleSheet scope={scope} configNames={configNames} />

      {/* LaunchConfigSheet — start/stop all configs from one place */}
      <LaunchConfigSheet
        scope={scope}
        configs={launchConfigs}
        state={launchState}
        onReload={reload}
        more={launch.more}
        onMore={launch.toggle}
        visible={launchSheetVisible}
        onClose={() => setLaunchSheetVisible(false)}
        onRun={(name) => handleRun(name)}
        onStop={(name) => handleStop(name)}
        onRestart={(name) => handleRestart(name)}
      />
    </View>
  );
}
