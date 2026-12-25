import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { openScreen } from '../../../lib/open-screen';
import { ProjectGroupList } from '../../../components/projects/ProjectGroupList';
import { ProjectOverview, ProjectStart } from '../../../components/projects/ProjectOverview';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import { useSharedDirectoryPolling } from '../../../hooks/useSharedBots';
import { useWorkerProjects, type Worker } from '../../../hooks/useWorkers';
import { useCloudAccount } from '../../../lib/cloud/account';

import { projectGroups } from '../../../lib/project-groups';
import { refreshSharedDirectory } from '../../../lib/shared-bots/directory';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

function RetryLine({ children, onPress, testID }: { children: string; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} className="min-h-11 px-5 pb-4">
      <Text className="text-mv-15 text-mv-text">{children}</Text>
    </Pressable>
  );
}

function retryCopy(workers: Worker[], incomplete: boolean) {
  const [offline, ...others] = workers.filter(({ state }) => state === 'offline');
  if (offline && others.length) return `${others.length + 1} workers are offline. Tap to retry.`;
  if (offline) return `${offline.server.label} is offline. Tap to retry.`;
  return incomplete && 'Some conversations couldn’t load. Tap to retry.';
}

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

function emptyCopy(workers: Worker[]) {
  if (!workers.length) return 'Add a worker to see its projects.';
  return workers.every(({ state }) => state === 'disconnected')
    ? 'Connect a worker to see its projects.'
    : 'No projects yet. Create one in Mainframe on your computer.';
}

export default function ProjectsScreen() {
  const { workers, loading, incomplete, refresh } = useWorkerProjects();
  const shared = useSharedDirectoryPolling();
  const groups = useMemo(() => projectGroups(workers, shared.projects), [workers, shared.projects]);
  const [selected, select] = useState<string>();
  const current = groups.find((g) => g.key === selected);
  const ended = useCloudAccount((s) => s.ended);
  const blocked = workers.find((w) => w.state === 'needs-repair' || w.state === 'disconnected');
  const retry = retryCopy(workers, incomplete);
  const refreshControl = useRefreshControl(loading, groups.length === 0 && !retry, () => {
    refresh();
    void refreshSharedDirectory();
  });
  if (current)
    return (
      <View className="flex-1 bg-mv-window-bg">
        <NavBar back="Projects" title={current.name} onBackPress={() => select(undefined)} />
        <ScrollView
          contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
          refreshControl={refreshControl}
        >
          <ProjectStart group={current} />
          <ProjectGroupList group={current} showWorker={workers.length > 1} />
        </ScrollView>
      </View>
    );
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large title="Projects" />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        {blocked && (
          <RetryLine testID="projects-worker" onPress={() => openScreen('/workers')}>
            {blocked.server.label +
              (blocked.state === 'needs-repair' ? ' needs pairing. Pair again' : ' is disconnected. Connect')}
          </RetryLine>
        )}
        {ended && (
          <RetryLine testID="projects-cloud" onPress={() => openScreen('/cloud')}>
            Signed out of Mainframe Cloud. Sign in
          </RetryLine>
        )}
        {retry && (
          <RetryLine testID="projects-retry" onPress={refresh}>
            {retry}
          </RetryLine>
        )}
        {shared.account && shared.status === 'failed' && (
          <RetryLine testID="shared-projects-retry" onPress={() => void refreshSharedDirectory()}>
            Shared projects couldn’t load. Tap to retry.
          </RetryLine>
        )}
        {!loading && !retry && groups.length === 0 && (
          <Text testID="projects-empty" className="px-5 pb-4 text-mv-15 text-mv-text-2">
            {emptyCopy(workers)}
          </Text>
        )}
        <ProjectOverview groups={groups} select={select} />
      </ScrollView>
    </View>
  );
}
