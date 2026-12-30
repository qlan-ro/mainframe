import { Pressable, View } from 'react-native';
import { Text } from '../ui/text';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { openWorkerPage, useLostWorker } from '../../hooks/useLostWorker';
import { useServersStore } from '../../store/servers';
import { MV_DARK, MV_LIGHT, MV_MONO, hexAlpha, serverTint } from '../../theme/tokens';
import { ConnDot, ServerChip, type ConnStatus } from '../ui/chips';
import { STATUS_COPY, statusTone, useServerStatus } from './status';

interface DaemonSelectorCardProps {
  onPress: () => void;
  testID?: string;
}

/**
 * Active-server selector card under the Sessions large title; opens the
 * switcher sheet. Tinted with the server's own colour so it reads as chrome
 * that belongs to that server, distinct from the neutral session cards.
 */
export function DaemonSelectorCard({ onPress, testID = 'daemon-selector' }: DaemonSelectorCardProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const servers = useServersStore((s) => s.servers);
  const activeId = useServersStore((s) => s.activeId);
  const statusOf = useServerStatus();
  const lost = useLostWorker();

  const active = servers.find((s) => s.id === activeId);
  if (!active) return null;

  const status = statusOf(active.id);
  const gone = lost?.loss === 'unreachable';
  const words = gone ? 'Can’t be reached' : lost?.loss === 'reconnecting' ? 'Reconnecting…' : STATUS_COPY[status];
  const c = serverTint(active.id);

  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={`Worker ${active.label}, ${words}${gone ? '' : '. Switch worker'}`}
        onPress={gone ? openWorkerPage : onPress}
        style={{
          paddingVertical: 10,
          paddingLeft: 11,
          paddingRight: 12,
          backgroundColor: hexAlpha(c, 0.1),
          borderRadius: 12,
          borderWidth: 0.5,
          borderColor: hexAlpha(c, 0.3),
        }}
        className="flex-row items-center gap-3"
      >
        <ServerChip d={active} size={38} testID={`${testID}-chip`} />
        <WorkerDetails active={active} status={lost && !gone ? 'connecting' : status} words={words} testID={testID} />
        {gone ? <ChevronRight size={16} color={t.text3} /> : <ChevronDown size={16} color={t.text3} />}
      </Pressable>
    </View>
  );
}

function WorkerDetails({
  active,
  status,
  words,
  testID,
}: {
  active: { label: string; host: string };
  status: ConnStatus;
  words: string;
  testID: string;
}) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="min-w-0 flex-1">
      <View style={{ gap: 7 }} className="flex-row items-center">
        <Text
          testID={`${testID}-label`}
          numberOfLines={1}
          style={{ letterSpacing: -0.2 }}
          className="shrink text-[15px] font-semibold text-mv-text"
        >
          {active.label}
        </Text>
        <ConnDot status={status} size={6} testID={`${testID}-dot`} />
        <Text
          testID={`${testID}-status`}
          style={{ color: statusTone(t, status) }}
          className="shrink-0 text-[12.5px] font-semibold"
        >
          {words}
        </Text>
      </View>
      <Text
        testID={`${testID}-host`}
        numberOfLines={1}
        style={{ fontFamily: MV_MONO, marginTop: 2 }}
        className="text-mv-12 text-mv-text-3"
      >
        {active.host}
      </Text>
    </View>
  );
}
