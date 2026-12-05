import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { ConnectionOverlay } from '../../components/ConnectionOverlay';
import { MV_SESSIONS_VM } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

/**
 * ConnectionOverlay drives its own visibility from `daemonClient.connected` on a
 * 2s delay timer; since this gallery route never calls `daemonClient.connect()`,
 * the overlay appears on its own — no forking needed.
 */
export default function GalleryConnOverlay() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return (
    <View testID="gallery-conn-overlay" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-conn-overlay-sessions"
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
      <ConnectionOverlay />
    </View>
  );
}
