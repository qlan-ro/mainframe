import { View } from 'react-native';
import { Text } from './text';
import { Lock, Server } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_ADAPTERS, MV_DARK, MV_LIGHT, serverTint } from '../../theme/tokens';
import { ProviderLogo } from './provider-logo';
import { Spin } from './spin';

function withAlpha(hex: string, alphaHex: string) {
  return `${hex}${alphaHex}`;
}

interface AdapterChipProps {
  adapter: keyof typeof MV_ADAPTERS;
  size?: number;
  testID?: string;
}

export function AdapterChip({ adapter, size = 40, testID = 'adapter-chip' }: AdapterChipProps) {
  const known = adapter in MV_ADAPTERS ? adapter : 'claude';
  const a = MV_ADAPTERS[known];
  return (
    <View
      testID={testID}
      style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: withAlpha(a.c, '1a') }}
      className="shrink-0 items-center justify-center"
    >
      <ProviderLogo adapter={known} size={Math.round(size * 0.5)} color={a.c} />
    </View>
  );
}

interface ServerChipDaemon {
  id: string;
  label: string;
}

interface ServerChipProps {
  d: ServerChipDaemon;
  size?: number;
  dim?: boolean;
  testID?: string;
}

export function ServerChip({ d, size = 40, dim, testID = 'server-chip' }: ServerChipProps) {
  const c = serverTint(d.id);
  const mono = (d.label.replace(/[^A-Za-z0-9]/g, '')[0] || 'S').toUpperCase();
  return (
    <View
      testID={testID}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        backgroundColor: withAlpha(c, '1f'),
        opacity: dim ? 0.55 : 1,
      }}
      className="shrink-0 items-center justify-center"
    >
      <Text style={{ color: c, fontSize: size * 0.42 }} className="font-bold">
        {mono}
      </Text>
      <View
        testID={`${testID}-badge`}
        style={{
          position: 'absolute',
          right: -3,
          bottom: -3,
          width: size * 0.42,
          height: size * 0.42,
          borderRadius: size * 0.14,
          backgroundColor: c,
        }}
        className="items-center justify-center border-[1.5px] border-mv-on-accent/90"
      >
        <Server size={size * 0.24} color={MV_LIGHT.onAccent} />
      </View>
    </View>
  );
}

export type ConnStatus = 'connected' | 'connecting' | 'unreachable' | 'needs-repair' | 'disconnected';

interface ConnDotProps {
  status: ConnStatus;
  size?: number;
  testID?: string;
}

export function ConnDot({ status, size = 10, testID = 'conn-dot' }: ConnDotProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  if (status === 'connecting') {
    return <Spin testID={testID} size={size + 2} color={t.amber} />;
  }
  if (status === 'needs-repair') {
    return <Lock testID={testID} size={size + 4} color={t.amber} />;
  }
  const dotClass = status === 'connected' ? 'bg-mv-green' : status === 'unreachable' ? 'bg-mv-red' : 'bg-mv-text-3';
  return (
    <View
      testID={testID}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      className={`shrink-0 ${dotClass}`}
    />
  );
}
