import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { DaemonOverlays } from '../../components/daemon/DaemonOverlays';
import { MV_DAEMONS_SEED, MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Full-screen opaque overlay when the active server ("Hetzner · hel1") is unreachable. */
export default function GalleryDaemonUnreach() {
  useForceColorScheme('light');
  useSeedServers(MV_DAEMONS_SEED, 'hel1');

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-unreach" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-unreach-sessions"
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
      <DaemonOverlays force />
    </View>
  );
}
