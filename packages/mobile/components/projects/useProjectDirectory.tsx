import { useEffect, useMemo, useState } from 'react';
import { RefreshControl } from 'react-native';
import { useWorkerProjects } from '../../hooks/useWorkers';
import { projectGroups } from '../../lib/project-groups';
import { refreshSharedDirectory, useSharedDirectory } from '../../lib/shared-bots/directory';

/** The spinner pushes the list down, so only a pull or the first load shows it. */
function useRefreshControl(loading: boolean, empty: boolean, refresh: () => void) {
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!loading) setPulled(false);
  }, [loading]);
  const onRefresh = () => {
    setPulled(true);
    refresh();
  };
  return <RefreshControl refreshing={loading && (pulled || empty)} onRefresh={onRefresh} />;
}

export function useProjectDirectory() {
  const { workers, loading, incomplete, refresh } = useWorkerProjects();
  const shared = useSharedDirectory();
  const groups = useMemo(() => projectGroups(workers, shared.projects), [workers, shared.projects]);
  const refreshControl = useRefreshControl(
    loading,
    groups.length === 0 && !incomplete && !workers.some((w) => w.state === 'offline'),
    () => {
      refresh();
      void refreshSharedDirectory();
    },
  );
  return { workers, loading, incomplete, refresh, groups, shared, refreshControl };
}
