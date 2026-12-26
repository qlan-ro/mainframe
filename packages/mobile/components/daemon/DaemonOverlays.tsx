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
import { useServerStatus } from './status';
import { DisconnectedPanel, NeedsRepairPanel, UnreachablePanel } from './DaemonOverlayPanels';
import { Btn } from '../ui/btn';
import type { ConnStatus } from '../ui/chips';
import { daemonClient } from '../../lib/daemon-client';
import { connectWorker } from '../../lib/switch-server';
import { useServersStore, type Server as ServerModel } from '../../store/servers';

type BlockingStatus = Extract<ConnStatus, 'unreachable' | 'needs-repair' | 'disconnected'>;

const BLOCKING: readonly string[] = ['unreachable', 'needs-repair', 'disconnected'] satisfies BlockingStatus[];

/** Screens that don't read the active worker, or name its state themselves. */
const EXEMPT = ['/welcome', '/settings', '/projects', '/conversation', '/cloud', '/invite', '/shared-bot'];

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

const isBlocking = (status?: ConnStatus): status is BlockingStatus => BLOCKING.includes(status ?? '');

function WorkerFallback({
  server,
  status,
  onSwitch,
  onRepair,
  canBrowse,
}: {
  server: ServerModel;
  status: BlockingStatus;
  onSwitch: () => void;
  onRepair: () => void;
  canBrowse: boolean;
}) {
  return (
    <Frame>
      {status === 'unreachable' ? (
        <UnreachablePanel server={server} onRetry={() => daemonClient.reconnect()} onSwitch={onSwitch} />
      ) : status === 'disconnected' ? (
        <DisconnectedPanel server={server} onConnect={() => connectWorker(server.id)} onSwitch={onSwitch} />
      ) : (
        <NeedsRepairPanel server={server} onRepair={onRepair} onSwitch={onSwitch} />
      )}
      {canBrowse && (
        <View className="mt-2.5 w-full max-w-[360px] self-center px-6">
          <Btn kind="secondary" testID="daemon-overlays-projects" onPress={() => router.navigate('/(tabs)/projects')}>
            Browse projects
          </Btn>
        </View>
      )}
    </Frame>
  );
}

/**
 * Full-screen opaque overlays for the active server's failure states — supersedes
 * `ConnectionOverlay`'s single generic state now that status is per-server.
 * "Switch worker" opens the same `DaemonSheet` switcher as the header pill, so its
 * row menu (rename/re-pair/remove) is wired here too.
 */
export function DaemonOverlays({ force = false }: { force?: boolean } = {}) {
  const pathname = usePathname();
  const servers = useServersStore((s) => s.servers);
  const activeId = useServersStore((s) => s.activeId);
  const statusOf = useServerStatus();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [repairTarget, setRepairTarget] = useState<ServerModel | null>(null);
  const [renameTarget, setRenameTarget] = useState<ServerModel | null>(null);

  const active = servers.find((s) => s.id === activeId) ?? null;
  const activeStatus = active ? statusOf(active.id) : undefined;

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
    (EXEMPT.includes(pathname) || pathname.startsWith('/settings/worker/') || pathname.startsWith('/gallery'));
  if (routeExempt || !active || !isBlocking(activeStatus)) return switcher;

  return (
    <>
      <WorkerFallback
        server={active}
        status={activeStatus}
        onSwitch={() => setSwitcherOpen(true)}
        onRepair={() => setRepairTarget(active)}
        canBrowse={!force}
      />
      {switcher}
    </>
  );
}
