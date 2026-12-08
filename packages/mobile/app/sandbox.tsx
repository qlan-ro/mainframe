import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { View, StatusBar } from 'react-native';
import { Text } from '../components/ui/text';
import PagerView from 'react-native-pager-view';
import { useLocalSearchParams } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { SandboxHeader } from '../components/sandbox/SandboxHeader';
import { SandboxTabBar } from '../components/sandbox/SandboxTabBar';
import { PreviewPage } from '../components/sandbox/PreviewPage';
import { ConsolePage } from '../components/sandbox/ConsolePage';
import { ConsoleSheet } from '../components/sandbox/ConsoleSheet';
import { LaunchConfigSheet } from '../components/sandbox/LaunchConfigSheet';
import { useConfigStatuses } from '../components/sandbox/useConfigStatuses';
import { useSandboxStore } from '../store/sandbox';
import { getLaunchConfigs, getLaunchStatus, startLaunch, stopLaunch } from '../lib/api';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

interface LaunchConfigRow {
  name: string;
  command: string;
  preview: boolean;
}

export default function SandboxScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const pagerRef = useRef<PagerView>(null);
  const previewRefreshRef = useRef<(() => void) | null>(null);
  const [launchConfigs, setLaunchConfigs] = useState<LaunchConfigRow[]>([]);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [launchSheetVisible, setLaunchSheetVisible] = useState(false);
  const consoleVisible = useSandboxStore((s) => s.consoleVisible);
  const setConsoleVisible = useSandboxStore((s) => s.setConsoleVisible);
  const setProcessStatuses = useSandboxStore((s) => s.setProcessStatuses);
  const setTunnelUrls = useSandboxStore((s) => s.setTunnelUrls);

  // Sort: preview configs first
  const sortedConfigs = useMemo(() => {
    const preview = launchConfigs.filter((c) => c.preview);
    const nonPreview = launchConfigs.filter((c) => !c.preview);
    return [...preview, ...nonPreview];
  }, [launchConfigs]);

  const activeConfig = sortedConfigs[activePageIndex];
  const configNames = useMemo(() => sortedConfigs.map((c) => c.name), [sortedConfigs]);

  const hasRunningProcess = useSandboxStore((s) => {
    if (!projectId) return false;
    for (const [k, status] of s.processStatuses) {
      if (k.startsWith(`${projectId}:`) && (status === 'running' || status === 'starting')) {
        return true;
      }
    }
    return false;
  });

  // Per-config store lookups for the active config
  const activeTunnelUrl = useSandboxStore((s) => {
    if (!projectId || !activeConfig) return null;
    return s.tunnelUrls.get(`${projectId}:${activeConfig.name}`) ?? null;
  });

  const activeProcessStatus = useSandboxStore((s) => {
    if (!projectId || !activeConfig) return 'stopped';
    return s.processStatuses.get(`${projectId}:${activeConfig.name}`) ?? 'stopped';
  });

  // Per-config statuses for the header's segmented config switcher
  const configStatuses = useConfigStatuses(projectId, configNames);

  // Fetch configs and statuses on mount
  useEffect(() => {
    if (!projectId) return;
    getLaunchConfigs(projectId)
      .then(setLaunchConfigs)
      .catch((err) => console.warn('[SandboxScreen] failed to load launch configs:', err));

    getLaunchStatus(projectId)
      .then(({ statuses, tunnelUrls }) => {
        setProcessStatuses(projectId, statuses);
        if (tunnelUrls && Object.keys(tunnelUrls).length > 0) {
          setTunnelUrls(projectId, tunnelUrls);
        }
      })
      .catch((err) => console.warn('[SandboxScreen] failed to load launch statuses:', err));
  }, [projectId, setProcessStatuses, setTunnelUrls]);

  // Auto-open launch configs when nothing is running
  useEffect(() => {
    if (launchConfigs.length > 0 && !hasRunningProcess) {
      setLaunchSheetVisible(true);
    }
  }, [launchConfigs, hasRunningProcess]);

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

  const handleRun = useCallback(
    (name?: string) => {
      const configName = name ?? activeConfig?.name;
      if (!projectId || !configName) return;
      navigateToConfig(configName);
      startLaunch(projectId, configName).catch((err) => console.warn('[SandboxScreen] start failed:', err));
    },
    [projectId, activeConfig, navigateToConfig],
  );

  const handleStop = useCallback(
    (name?: string) => {
      const configName = name ?? activeConfig?.name;
      if (!projectId || !configName) return;
      stopLaunch(projectId, configName).catch((err) => console.warn('[SandboxScreen] stop failed:', err));
    },
    [projectId, activeConfig],
  );

  const handleRestart = useCallback(
    (name?: string) => {
      const configName = name ?? activeConfig?.name;
      if (!projectId || !configName) return;
      stopLaunch(projectId, configName)
        .then(() => startLaunch(projectId, configName))
        .catch((err) => console.warn('[SandboxScreen] restart failed:', err));
    },
    [projectId, activeConfig],
  );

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
        onRestart={() => handleRestart()}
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
                  projectId={projectId ?? ''}
                  configName={config.name}
                  refreshRef={previewRefreshRef}
                  isFullscreen={isFullscreen}
                />
              ) : (
                <ConsolePage projectId={projectId ?? ''} configName={config.name} />
              )}
            </View>
          ))}
        </PagerView>
      ) : (
        <View style={{ flex: 1, alignItems: 'center', paddingTop: 80 }}>
          <Text style={{ color: t.text2, fontSize: 17, lineHeight: 22 }}>Loading launch configurations...</Text>
        </View>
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
      <ConsoleSheet projectId={projectId ?? ''} configNames={configNames} />

      {/* LaunchConfigSheet — start/stop all configs from one place */}
      <LaunchConfigSheet
        projectId={projectId ?? ''}
        configs={launchConfigs}
        visible={launchSheetVisible}
        onClose={() => setLaunchSheetVisible(false)}
        onRun={(name) => handleRun(name)}
        onStop={(name) => handleStop(name)}
        onRestart={(name) => handleRestart(name)}
      />
    </View>
  );
}
