import { LaunchInput } from './LaunchInput';
import { useMemo, useRef, useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { BottomSheetFlatList, BottomSheetScrollView } from '@gorhom/bottom-sheet';
import type { BottomSheetFlatListMethods } from '@gorhom/bottom-sheet';
import { useUniwind } from 'uniwind';
import { useSandboxStore, filterByScope } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { renderLogLine } from './ConsolePage';

interface LogEntry {
  timestamp: number;
  level: string;
  text: string;
}

const EMPTY_LOGS: LogEntry[] = [];

interface ConsoleSheetProps {
  scope: string;
  configNames: string[];
}

export function ConsoleSheet({ scope, configNames }: ConsoleSheetProps) {
  const visible = useSandboxStore((s) => s.consoleVisible);
  const toggleConsole = useSandboxStore((s) => s.toggleConsole);
  const allLogs = useSandboxStore((s) => s.logs);
  const allStatuses = useSandboxStore((s) => s.processStatuses);
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const listRef = useRef<BottomSheetFlatListMethods>(null);
  const [selectedConfig, setSelectedConfig] = useState<string | null>(null);

  // Filter to only show running configurations
  const runningConfigs = useMemo(() => {
    const statuses = filterByScope(allStatuses, scope);
    return configNames.filter((name) => {
      const status = statuses.get(name);
      return status === 'running' || status === 'starting';
    });
  }, [configNames, allStatuses, scope]);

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
    const scopeLogs = filterByScope(allLogs, scope);
    const entries = scopeLogs.get(selectedConfig);
    return entries && entries.length > 0 ? entries : EMPTY_LOGS;
  }, [allLogs, scope, selectedConfig]);

  useEffect(() => {
    if (visible && logs.length > 0) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [visible, logs]);

  return (
    <Sheet visible={visible} onClose={toggleConsole} fixedHeight={360} testID="console-sheet">
      <SheetTitle title="Console" onClose={toggleConsole} testID="console-sheet-title" />

      {runningConfigs.length > 1 && (
        <View style={{ height: 44, marginBottom: 4 }}>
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
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  hitSlop={{ top: 7, bottom: 7 }}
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
          renderItem={renderLogLine}
          contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
        />
        {visible && selectedConfig && runningConfigs.includes(selectedConfig) && (
          <LaunchInput key={JSON.stringify([scope, selectedConfig])} scope={scope} name={selectedConfig} />
        )}
      </View>
    </Sheet>
  );
}
