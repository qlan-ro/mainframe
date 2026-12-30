import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Lock, RefreshCw, Server } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Text } from '../ui/text';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import type { Worker } from '../../hooks/useWorkers';
import { OtherWorkers } from './OtherWorkers';
import type { Server as ServerModel } from '../../store/servers';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';

function usePalette() {
  const { theme } = useUniwind();
  return { t: theme === 'dark' ? MV_DARK : MV_LIGHT, dark: theme === 'dark' };
}

function HostCapsule({ host, badge }: { host: string; badge?: ReactNode }) {
  const { t } = usePalette();
  return (
    <View
      testID="daemon-overlays-host"
      className="mt-3 max-w-full flex-row items-center gap-1.5 rounded-r11 border-hairline border-mv-border bg-mv-content px-3 py-1.5"
    >
      <Server size={13} color={t.text3} />
      <Text className="shrink font-mono text-mv-12 text-mv-text-2">{host}</Text>
      {badge}
    </View>
  );
}

function PanelShell({
  testID,
  graphic,
  title,
  body,
  more,
  actions,
}: {
  testID: string;
  graphic: ReactNode;
  title: string;
  body: string;
  /** Between the words and the buttons. */
  more: ReactNode;
  actions: ReactNode;
}) {
  return (
    <View testID={testID} className="w-full items-center">
      <View className="w-full max-w-[360px] items-center px-6">
        <View style={{ width: 60, height: 60 }} className="items-center justify-center">
          {graphic}
        </View>
        <Text
          accessibilityRole="header"
          className="mt-[18px] text-center text-mv-20 font-bold -tracking-[0.3px] text-mv-text"
        >
          {title}
        </Text>
        <Text className="mt-[7px] text-center text-mv-14 leading-5 text-mv-text-2">{body}</Text>
      </View>
      {more}
      <View className="mt-6 w-full max-w-[360px] gap-2.5 px-6">{actions}</View>
    </View>
  );
}

function SwitchServerButton({ onSwitch }: { onSwitch: () => void }) {
  const { t } = usePalette();
  return (
    <Btn testID="daemon-overlays-switch" kind="secondary" onPress={onSwitch}>
      <View className="flex-row items-center gap-1.5">
        <Server size={16} color={t.text} />
        <Text className="text-mv-17 font-semibold text-mv-text">Switch worker</Text>
      </View>
    </Btn>
  );
}

const MINUTE = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

export function lastAnswer(at: number | undefined, now = Date.now()): string {
  if (at === undefined) return '';
  const today = new Date(at).toDateString() === new Date(now).toDateString();
  return `It last answered at ${MINUTE.format(at)}${today ? '' : ` on ${DAY.format(at)}`}.\n`;
}

export function UnreachablePanel({
  server,
  answeredAt,
  others,
  onRetry,
}: {
  server: ServerModel;
  answeredAt?: number;
  others: Worker[];
  onRetry: () => void;
}) {
  const { t } = usePalette();
  const main = others.length === 0;
  return (
    <PanelShell
      testID="daemon-overlays-unreachable"
      graphic={
        <>
          <View style={{ position: 'absolute' }}>
            <Spin testID="daemon-overlays-unreachable-spin" size={60} color={t.amber} />
          </View>
          <Server size={24} color={t.amber} />
        </>
      }
      title={`Can’t reach ${server.label}`}
      body={`${lastAnswer(answeredAt)}Mainframe keeps trying.`}
      more={<OtherWorkers workers={others} />}
      actions={
        <Btn testID="daemon-overlays-retry" kind={main ? 'primary' : 'secondary'} onPress={onRetry}>
          <View className="flex-row items-center gap-1.5">
            <RefreshCw size={16} color={main ? MV_LIGHT.onAccent : t.text} />
            <Text className={`text-mv-17 font-semibold ${main ? 'text-mv-on-accent' : 'text-mv-text'}`}>Retry now</Text>
          </View>
        </Btn>
      }
    />
  );
}

export function DisconnectedPanel({
  server,
  onConnect,
  onSwitch,
}: {
  server: ServerModel;
  onConnect: () => void;
  onSwitch: () => void;
}) {
  const { t } = usePalette();
  return (
    <PanelShell
      testID="daemon-overlays-disconnected"
      graphic={<Server size={26} color={t.text3} />}
      title={`${server.label} is disconnected`}
      body="You disconnected it from this phone. It’s still paired."
      more={<HostCapsule host={server.host} />}
      actions={
        <>
          <Btn testID="daemon-overlays-connect" kind="primary" onPress={onConnect}>
            Connect
          </Btn>
          <SwitchServerButton onSwitch={onSwitch} />
        </>
      }
    />
  );
}

export function NeedsRepairPanel({
  server,
  onRepair,
  onSwitch,
}: {
  server: ServerModel;
  onRepair: () => void;
  onSwitch: () => void;
}) {
  const { t, dark } = usePalette();
  const badge = (
    <Text
      className="ml-1 font-mono text-mv-12 font-bold text-mv-amber"
      style={{
        backgroundColor: hexAlpha(t.amber, dark ? 0.18 : 0.14),
        borderRadius: 5,
        paddingHorizontal: 6,
        paddingVertical: 1,
      }}
    >
      401
    </Text>
  );
  return (
    <PanelShell
      testID="daemon-overlays-needs-repair"
      graphic={
        <View
          style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: hexAlpha(t.amber, dark ? 0.16 : 0.12) }}
          className="items-center justify-center"
        >
          <Lock size={26} color={t.amber} />
        </View>
      }
      title={`Pair ${server.label} again`}
      body="The worker rejected your access token — it was revoked or expired. Pair again to get a fresh one."
      more={<HostCapsule host={server.host} badge={badge} />}
      actions={
        <>
          <Btn testID="daemon-overlays-repair" kind="primary" onPress={onRepair}>
            <View className="flex-row items-center gap-1.5">
              <Lock size={16} color={MV_LIGHT.onAccent} />
              <Text className="text-mv-17 font-semibold text-mv-on-accent">Pair again</Text>
            </View>
          </Btn>
          <SwitchServerButton onSwitch={onSwitch} />
        </>
      }
    />
  );
}
