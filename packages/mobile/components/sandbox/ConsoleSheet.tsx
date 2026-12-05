import { useMemo, useCallback, useRef, useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { BottomSheetFlatList, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import type { BottomSheetFlatListMethods } from '@gorhom/bottom-sheet';
import { useColorScheme } from 'nativewind';
import { useSandboxStore, filterByProject } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { logLineColor } from './ConsolePage';

interface LogEntry {
  timestamp: number;
  level: string;
  text: string;
}

const EMPTY_LOGS: LogEntry[] = [];

interface ConsoleSheetProps {
  projectId: string;
  configNames: string[];
}

export function ConsoleSheet({ projectId, configNames }: ConsoleSheetProps) {
  const visible = useSandboxStore((s) => s.consoleVisible);
  const toggleConsole = useSandboxStore((s) => s.toggleConsole);
  const allLogs = useSandboxStore((s) => s.logs);
  const allStatuses = useSandboxStore((s) => s.processStatuses);
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const listRef = useRef<BottomSheetFlatListMethods>(null);
  const [selectedConfig, setSelectedConfig] = useState<string | null>(null);

  // Filter to only show running configurations
  const runningConfigs = useMemo(() => {
    const statuses = filterByProject(allStatuses, projectId);
    return configNames.filter((name) => {
      const status = statuses.get(name);
      return status === 'running' || status === 'starting';
    });
  }, [configNames, allStatuses, projectId]);

  // Auto-select first running config if none selected or current selection stopped
  useEffect(() => {
    if (runningConfigs.length > 0) {
      if (selectedConfig === null || !runningConfigs.includes(selectedConfig)) {
        setSelectedConfig(runningConfigs[0]!);
      }
    }
  }, [runningConfigs, selectedConfig]);

  const logs = useMemo(() => {
    if (!selectedConfig) return EMPTY_LOGS;
    const projectLogs = filterByProject(allLogs, projectId);
    const entries = projectLogs.get(selectedConfig);
    return entries && entries.length > 0 ? entries : EMPTY_LOGS;
  }, [allLogs, projectId, selectedConfig]);

  useEffect(() => {
    if (visible && logs.length > 0) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [visible, logs.length]);

  const renderItem = useCallback(
    ({ item }: { item: LogEntry }) => (
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={{ color: logLineColor(t, item), fontFamily: MV_MONO, fontSize: 11.5, lineHeight: 17 }}
      >
        {item.text}
      </Text>
    ),
    [t],
  );

  return (
    <Sheet visible={visible} onClose={toggleConsole} fixedHeight={360} testID="console-sheet">
      <SheetTitle title="Console" onClose={toggleConsole} testID="console-sheet-title" />

      {runningConfigs.length > 1 && (
        <View style={{ height: 36, marginBottom: 8 }}>
          <BottomSheetScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ alignItems: 'center', gap: 8, paddingHorizontal: 20 }}
            focusHook={() => {}}
            scrollEventsHandlersHook={() => ({})}
          >
            {runningConfigs.map((name) => {
              const active = selectedConfig === name;
              return (
                <Pressable
                  key={name}
                  testID={`console-sheet-config-${name}`}
                  onPress={() => setSelectedConfig(name)}
                  style={{
                    paddingVertical: 6,
                    paddingHorizontal: 12,
                    borderRadius: 8,
                    backgroundColor: active ? t.chipBg : 'transparent',
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      color: active ? t.text : t.text3,
                      fontSize: 13,
                      lineHeight: 18,
                      fontWeight: active ? '600' : '500',
                    }}
                  >
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </BottomSheetScrollView>
        </View>
      )}

      <View
        testID="console-sheet-pane"
        style={{
          flex: 1,
          marginHorizontal: 16,
          borderRadius: 11,
          overflow: 'hidden',
          backgroundColor: t.termBg,
          borderWidth: 0.5,
          borderColor: t.border,
        }}
      >
        <BottomSheetFlatList
          testID="console-sheet-list"
          ref={listRef}
          data={logs}
          keyExtractor={(_, i: number) => String(i)}
          renderItem={renderItem}
          contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
        />
      </View>
    </Sheet>
  );
}
