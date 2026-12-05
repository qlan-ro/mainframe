import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { RenameSheet } from '../../components/daemon/RenameSheet';
import { useServersStore } from '../../store/servers';
import { MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Rename sheet open on the active server ("Studio"). */
export default function GalleryDaemonRename() {
  useForceColorScheme('light');
  useSeedServers();
  const server = useServersStore((s) => s.servers.find((srv) => srv.id === 'studio') ?? null);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-rename" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-rename-sessions"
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
      <RenameSheet visible server={server} onClose={() => {}} />
    </View>
  );
}
