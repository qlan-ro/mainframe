import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { AddServerSheet } from '../../components/daemon/AddServerSheet';
import { MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Add-server sheet (URL step) over the sessions backdrop. */
export default function GalleryDaemonAdd() {
  useForceColorScheme('light');
  useSeedServers();

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-add" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-add-sessions"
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
      <AddServerSheet visible onClose={() => {}} testID="gallery-daemon-add-sheet" />
    </View>
  );
}
