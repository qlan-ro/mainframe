import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Keyboard, ScrollView, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DaemonSheet } from './DaemonSheet';
import { AddServerSheet } from './AddServerSheet';
import { RenameSheet } from './RenameSheet';
import { RepairSheet } from './RepairSheet';
import { confirmRemoveServer } from './RemoveConfirm';
import { NeedsRepairPanel, UnreachablePanel } from './DaemonOverlayPanels';
import { Btn } from '../ui/btn';
import { daemonClient } from '../../lib/daemon-client';
import { useServersStore, type ServerStatus, type Server as ServerModel } from '../../store/servers';

function Frame({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  // The composer under the overlay keeps its draft; only its keyboard has to go.
  useEffect(() => {
    Keyboard.dismiss();
  }, []);
  return (
    // No zIndex: paint order already puts this above the screens, and a zIndex here would
    // also lift it above the sheet portal host — hiding the switcher this overlay opens.
    <View
      testID="daemon-overlays"
      accessibilityViewIsModal
      className="bg-mv-window-bg"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {children}
      </ScrollView>
    </View>
  );
}

function WorkerFallback({
  server,
  status,
  onSwitch,
  onRepair,
  canBrowse,
}: {
  server: ServerModel;
  status: Extract<ServerStatus, 'unreachable' | 'needs-repair'>;
  onSwitch: () => void;
  onRepair: () => void;
  canBrowse: boolean;
}) {
  return (
    <Frame>
      {status === 'unreachable' ? (
        <UnreachablePanel server={server} onRetry={() => daemonClient.reconnect()} onSwitch={onSwitch} />
      ) : (
        <NeedsRepairPanel server={server} onRepair={onRepair} onSwitch={onSwitch} />
      )}
      {canBrowse && (
        <View className="mt-2.5 w-full max-w-[360px] self-center px-6">
          <Btn kind="secondary" testID="daemon-overlays-bots" onPress={() => router.push('/bots')}>
            Browse Bots
          </Btn>
        </View>
      )}
    </Frame>
  );
}

/**
 * Full-screen opaque overlays for the active server's failure states — supersedes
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

  const routeExempt =
    !force &&
    (pathname === '/welcome' || pathname === '/bots' || pathname === '/bot' || pathname.startsWith('/gallery'));
  if (routeExempt || !active || (activeStatus !== 'unreachable' && activeStatus !== 'needs-repair')) {
    return switcher;
  }

  return (
    <>
      <WorkerFallback
        server={active}
        status={activeStatus}
        onSwitch={() => setSwitcherOpen(true)}
        onRepair={() => setRepairTarget(active)}
        canBrowse={!force && servers.length > 1}
      />
      {switcher}
    </>
  );
}
