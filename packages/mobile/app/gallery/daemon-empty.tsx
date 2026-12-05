import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { DaemonSheet } from '../../components/daemon/DaemonSheet';
import { useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/** Empty switcher — "Pair your first server" state, no servers registered. */
export default function GalleryDaemonEmpty() {
  useForceColorScheme('light');
  useSeedServers([], null);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-daemon-empty" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-daemon-empty-sessions"
          activeSessions={[]}
          recentSessions={[]}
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
          canCreate={false}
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
