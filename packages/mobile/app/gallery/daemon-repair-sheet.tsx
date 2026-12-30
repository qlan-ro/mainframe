import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { RepairSheet } from '../../components/daemon/RepairSheet';
import { useServersStore } from '../../store/servers';
import { MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Pair again sheet with the 6-char code boxes, on the needs-repair server ("Old laptop"). */
export default function GalleryDaemonRepairSheet() {
  useForceColorScheme('light');
  useSeedServers();
  const server = useServersStore((s) => s.servers.find((srv) => srv.id === 'oldbox') ?? null);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-repair-sheet" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-repair-sheet-sessions"
          activeSessions={MV_SESSIONS_VM.slice(0, 2)}
          recentSessions={MV_SESSIONS_VM.slice(2)}
          projectFilters={PROJECT_FILTERS}
          activeFilter="All"
          onFilterChange={() => {}}
          search=""
          onSearchChange={() => {}}
          refreshing={false}
          onRefresh={() => {}}
          onSessionPress={() => {}}
          onArchive={(_id, close) => close()}
          onOpenSandbox={() => {}}
          onNewSession={() => {}}
          canCreate
        />
      </View>
      <RepairSheet visible server={server} onClose={() => {}} />
    </View>
  );
}
