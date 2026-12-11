import { useState } from 'react';
import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { Text } from '../ui/text';
import { BlurView } from 'expo-blur';
import { usePathname } from 'expo-router';
import { Lock, RefreshCw, Server } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Btn } from '../ui/btn';
import { Spin } from '../ui/spin';
import { DaemonSheet } from './DaemonSheet';
import { AddServerSheet } from './AddServerSheet';
import { RenameSheet } from './RenameSheet';
import { RepairSheet } from './RepairSheet';
import { confirmRemoveServer } from './RemoveConfirm';
import { daemonClient } from '../../lib/daemon-client';
import { useServersStore, type Server as ServerModel } from '../../store/servers';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';

function Frame({ children }: { children: ReactNode }) {
  const { theme } = useUniwind();
  const palette = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    // No zIndex: paint order already puts this above the screens, and a zIndex here would
    // also lift it above the sheet portal host — hiding the switcher this overlay opens.
    <View testID="daemon-overlays" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      {Platform.OS === 'ios' ? (
        <BlurView intensity={40} tint="default" style={{ flex: 1, backgroundColor: hexAlpha(palette.windowBg, 0.55) }}>
          {children}
        </BlurView>
      ) : (
        <View className="flex-1 bg-mv-window-bg/90">{children}</View>
      )}
    </View>
  );
}

function HostCapsule({ host, badge }: { host: string; badge?: ReactNode }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID="daemon-overlays-host"
      className="mt-3 flex-row items-center gap-1.5 rounded-r11 border-hairline border-mv-border bg-mv-content px-3 py-1.5"
    >
      <Server size={13} color={t.text3} />
      <Text className="font-mono text-mv-12 text-mv-text-2">{host}</Text>
      {badge}
    </View>
  );
}

function UnreachablePanel({
  server,
  onRetry,
  onSwitch,
}: {
  server: ServerModel;
  onRetry: () => void;
  onSwitch: () => void;
}) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View testID="daemon-overlays-unreachable" className="items-center px-7">
      <View style={{ width: 60, height: 60 }} className="items-center justify-center">
        <View style={{ position: 'absolute' }}>
          <Spin testID="daemon-overlays-unreachable-spin" size={60} color={t.amber} />
        </View>
        <Server size={24} color={t.amber} />
      </View>
      <Text className="mt-[18px] text-center text-mv-20 font-bold -tracking-[0.3px] text-mv-text">
        Can&apos;t reach {server.label}
      </Text>
      <Text className="mt-[7px] max-w-[280px] text-center text-mv-14 leading-5 text-mv-text-2">
        Retrying over the tunnel. The server is offline or its tunnel restarted.
      </Text>
      <HostCapsule host={server.host} />
      <View className="mt-6 w-full max-w-[320px] flex-row gap-2.5">
        <Btn testID="daemon-overlays-retry" kind="primary" flex onPress={onRetry}>
          <View className="flex-row items-center gap-1.5">
            <RefreshCw size={16} color={MV_LIGHT.onAccent} />
            <Text className="text-mv-17 font-semibold text-mv-on-accent">Retry Now</Text>
          </View>
        </Btn>
        <Btn testID="daemon-overlays-switch" kind="secondary" flex onPress={onSwitch}>
          <View className="flex-row items-center gap-1.5">
            <Server size={16} color={t.text} />
            <Text className="text-mv-17 font-semibold text-mv-text">Switch Server</Text>
          </View>
        </Btn>
      </View>
    </View>
  );
}

function NeedsRepairPanel({
  server,
  onRepair,
  onSwitch,
}: {
  server: ServerModel;
  onRepair: () => void;
  onSwitch: () => void;
}) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View testID="daemon-overlays-needs-repair" className="items-center px-7">
      <View
        style={{
          width: 60,
          height: 60,
          borderRadius: 18,
          backgroundColor: hexAlpha(t.amber, colorScheme === 'dark' ? 0.16 : 0.12),
        }}
        className="items-center justify-center"
      >
        <Lock size={26} color={t.amber} />
      </View>
      <Text className="mt-[18px] text-center text-mv-20 font-bold -tracking-[0.3px] text-mv-text">
        {server.label} needs re-pairing
      </Text>
      <Text className="mt-[7px] max-w-[290px] text-center text-mv-14 leading-5 text-mv-text-2">
        The server rejected your access token — it was revoked or expired. Re-pair to get a fresh one.
      </Text>
      <HostCapsule
        host={server.host}
        badge={
          <Text
            className="ml-1 font-mono text-mv-12 font-bold text-mv-amber"
            style={{
              backgroundColor: hexAlpha(t.amber, colorScheme === 'dark' ? 0.18 : 0.14),
              borderRadius: 5,
              paddingHorizontal: 6,
              paddingVertical: 1,
            }}
          >
            401
          </Text>
        }
      />
      <View className="mt-6 w-full max-w-[320px] flex-row gap-2.5">
        <Btn testID="daemon-overlays-repair" kind="primary" flex onPress={onRepair}>
          <View className="flex-row items-center gap-1.5">
            <Lock size={16} color={MV_LIGHT.onAccent} />
            <Text className="text-mv-17 font-semibold text-mv-on-accent">Re-pair</Text>
          </View>
        </Btn>
        <Btn testID="daemon-overlays-switch" kind="secondary" flex onPress={onSwitch}>
          <View className="flex-row items-center gap-1.5">
            <Server size={16} color={t.text} />
            <Text className="text-mv-17 font-semibold text-mv-text">Switch Server</Text>
          </View>
        </Btn>
      </View>
    </View>
  );
}

/**
 * Full-screen frost overlays for the active server's failure states — supersedes
 * `ConnectionOverlay`'s single generic state now that status is per-server.
 * "Switch Server" opens the same `DaemonSheet` switcher as the header pill, so its
 * row menu (rename/re-pair/remove) is wired here too.
 */
export function DaemonOverlays({ force = false }: { force?: boolean } = {}) {
  const pathname = usePathname();
  const servers = useServersStore((s) => s.servers);
  const activeId = useServersStore((s) => s.activeId);
  const status = useServersStore((s) => s.status);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [repairTarget, setRepairTarget] = useState<ServerModel | null>(null);
  const [renameTarget, setRenameTarget] = useState<ServerModel | null>(null);

  const active = servers.find((s) => s.id === activeId) ?? null;
  const activeStatus = active ? status[active.id] : undefined;

  const findServer = (id: string) => servers.find((s) => s.id === id) ?? null;

  const switcher = (
    <>
      <DaemonSheet
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onAddServer={() => {
          setSwitcherOpen(false);
          setAddServerOpen(true);
        }}
        onRename={(id) => setRenameTarget(findServer(id))}
        onRepair={(id) => setRepairTarget(findServer(id))}
        onRemove={(id) => {
          const target = findServer(id);
          if (target) confirmRemoveServer(target);
        }}
      />
      <AddServerSheet visible={addServerOpen} onClose={() => setAddServerOpen(false)} />
      <RenameSheet visible={renameTarget !== null} server={renameTarget} onClose={() => setRenameTarget(null)} />
      <RepairSheet visible={repairTarget !== null} server={repairTarget} onClose={() => setRepairTarget(null)} />
    </>
  );

  const routeExempt = !force && (pathname === '/welcome' || pathname.startsWith('/gallery'));
  if (routeExempt || !active || (activeStatus !== 'unreachable' && activeStatus !== 'needs-repair')) {
    return switcher;
  }

  return (
    <>
      <Frame>
        <View className="flex-1 items-center justify-center">
          {activeStatus === 'unreachable' ? (
            <UnreachablePanel
              server={active}
              onRetry={() => daemonClient.reconnect()}
              onSwitch={() => setSwitcherOpen(true)}
            />
          ) : (
            <NeedsRepairPanel
              server={active}
              onRepair={() => setRepairTarget(active)}
              onSwitch={() => setSwitcherOpen(true)}
            />
          )}
        </View>
      </Frame>
      {switcher}
    </>
  );
}
