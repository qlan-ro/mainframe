import { View } from 'react-native';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { NewSessionSheet } from '../../components/sessions/NewSessionSheet';
import { MV_PROJECTS_FULL, MV_SESSIONS_VM } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

export default function GalleryNewSession() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return (
    <View testID="gallery-new-session" className="flex-1 bg-mv-window-bg">
      <View style={{ flex: 1, opacity: 0.6 }} pointerEvents="none">
        <SessionsHome
          testID="gallery-new-session-sessions"
          activeSessions={MV_SESSIONS_VM.slice(0, 2)}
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
          canCreate
        />
      </View>
      <NewSessionSheet
        testID="gallery-new-session-sheet"
        visible
        onClose={() => {}}
        projects={MV_PROJECTS_FULL}
        onSelect={() => {}}
      />
    </View>
  );
}
