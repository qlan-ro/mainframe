import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { DaemonSheet } from '../../components/daemon/DaemonSheet';
import { MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Server switcher sheet open over the sessions backdrop, all four statuses represented. */
export default function GalleryDaemonSheet() {
  useForceColorScheme('light');
  useSeedServers();

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-sheet" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-sheet-sessions"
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
      <DaemonSheet
        visible
        onClose={() => {}}
        onAddServer={() => {}}
        onRename={() => {}}
        onRepair={() => {}}
        onRemove={() => {}}
      />
    </View>
  );
}
