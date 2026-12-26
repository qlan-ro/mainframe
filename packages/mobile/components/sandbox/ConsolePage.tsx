import { terminalText } from '@qlan-ro/mainframe-client-core/api/terminal-text';
import { LaunchInput } from './LaunchInput';
import { useRef, useEffect } from 'react';
import { View, FlatList } from 'react-native';
import { Text } from '../ui/text';
import { Play } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { useSandboxStore } from '../../store/sandbox';
import { MV_DARK, MV_LIGHT, MV_MONO, hexAlpha } from '../../theme/tokens';
import type { MVTheme } from '../../theme/tokens';

interface LogEntry {
  timestamp: number;
  level: string;
  text: string;
}

const EMPTY_LOGS: LogEntry[] = [];

interface ConsolePageProps {
  scope: string;
  configName: string;
}

/** Real log entries only carry `level`; kind is inferred from level + a few well-known text prefixes. */
export function logLineColor(t: MVTheme, entry: LogEntry): string {
  const text = entry.text;
  if (entry.level === 'error') return t.red;
  if (entry.level === 'warn') return t.termAmber;
  if (text.startsWith('$ ')) return t.termFg;
  if (text.startsWith('> ')) return t.termCmt;
  if (text.startsWith('✓')) return t.termGreen;
  if (text.startsWith('Hot reload')) return t.termCyan;
  if (/^\s/.test(text)) return t.termCmt;
  return t.termCmt;
}

/** Whole and selectable: the end of a long line is often the error, and it has to be copied somewhere. */
function LogLine({ entry }: { entry: LogEntry }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Text selectable style={{ color: logLineColor(t, entry), fontFamily: MV_MONO, fontSize: 12, lineHeight: 17 }}>
      {terminalText(entry.text).replace(/\n$/, '')}
    </Text>
  );
}

export const renderLogLine = ({ item }: { item: LogEntry }) => <LogLine entry={item} />;

export function ConsolePage({ scope, configName }: ConsolePageProps) {
  const listRef = useRef<FlatList>(null);
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const processStatus = useSandboxStore((s) => s.processStatuses.get(`${scope}:${configName}`) ?? 'stopped');

  const logs = useSandboxStore((s) => s.logs.get(`${scope}:${configName}`) ?? EMPTY_LOGS);

  const isRunning = processStatus === 'running' || processStatus === 'starting';

  useEffect(() => {
    if (logs.length > 0) {
      listRef.current?.scrollToEnd({ animated: true });
    }
  }, [logs]);

  return (
    <View style={{ flex: 1, backgroundColor: t.windowBg }}>
      <View
        testID="console-page-pane"
        style={{
          flex: 1,
          margin: 12,
          marginBottom: 0,
          borderTopLeftRadius: 11,
          borderTopRightRadius: 11,
          overflow: 'hidden',
          backgroundColor: t.termBg,
          borderWidth: 0.5,
          borderColor: t.border,
          borderBottomWidth: 0,
        }}
      >
        {!isRunning && logs.length === 0 ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                backgroundColor: hexAlpha(t.termFg, 0.1),
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
              }}
            >
              <Play color={t.termGreen} size={24} />
            </View>
            <Text style={{ color: t.termFg, fontSize: 17, lineHeight: 22 }}>Tap play to start</Text>
            <Text style={{ color: t.termCmt, fontSize: 13, lineHeight: 18, marginTop: 4 }}>{configName}</Text>
          </View>
        ) : (
          <FlatList
            testID="console-page-list"
            ref={listRef}
            data={logs}
            keyExtractor={(_, i) => String(i)}
            renderItem={renderLogLine}
            contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 14 }}
          />
        )}
        {isRunning && <LaunchInput key={JSON.stringify([scope, configName])} scope={scope} name={configName} />}
      </View>
    </View>
  );
}
