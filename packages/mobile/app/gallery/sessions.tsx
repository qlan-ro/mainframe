import { useState } from 'react';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { MV_SESSIONS_VM, useSeedServers } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const PROJECT_FILTERS = ['All', 'mainframe', 'mainframe-mobile', 'dotfiles'];

export default function GallerySessions() {
  useForceColorScheme('light');
  useSeedServers();
  const [activeFilter, setActiveFilter] = useState('All');
  const [search, setSearch] = useState('');

  if (!__DEV__) return null;

  return (
    <SessionsHome
      testID="gallery-sessions"
      groups={[
        { label: 'Needs you', rows: MV_SESSIONS_VM.filter((s) => s.attention) },
        { label: 'Today', rows: MV_SESSIONS_VM.filter((s) => !s.attention) },
      ]}
      projectFilters={PROJECT_FILTERS}
      activeFilter={activeFilter}
      onFilterChange={setActiveFilter}
      search={search}
      onSearchChange={setSearch}
      refreshing={false}
      onRefresh={() => {}}
      onSessionPress={() => {}}
      onArchive={(_id, close) => close()}
      onOpenSandbox={() => {}}
      onNewSession={() => {}}
      onOpenDaemonSheet={() => {}}
      canCreate
    />
  );
}
