import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { openScreen } from '../../../lib/open-screen';
import { useProjectDirectory } from '../../../components/projects/useProjectDirectory';
import { ProjectOverview } from '../../../components/projects/ProjectOverview';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import type { Worker } from '../../../hooks/useWorkers';
import { useCloudAccount } from '../../../lib/cloud/account';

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

function emptyCopy(workers: Worker[]) {
  if (!workers.length) return 'Add a worker to see its projects.';
  return 'No projects yet. Create one in Mainframe on your computer.';
}

export default function ProjectsScreen() {
  const { workers, loading, incomplete, refresh, groups, shared, refreshControl } = useProjectDirectory();
  const select = (project: string) => router.push({ pathname: '/(tabs)/projects/[project]', params: { project } });
  const ended = useCloudAccount((s) => s.ended);
  const retry = retryCopy(workers, incomplete);
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large title="Projects" />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        <WorkerActions workers={workers} empty={!groups.length && !loading && !retry} />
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
        <ProjectOverview groups={groups} select={select} />
      </ScrollView>
    </View>
  );
}

function WorkerActions({ workers, empty }: { workers: Worker[]; empty: boolean }) {
  const blocked = workers.find((w) => w.state === 'needs-repair');
  const disconnected = workers.filter((w) => w.state === 'disconnected');
  const openWorker = (id: string) => openScreen({ pathname: '/(tabs)/settings/worker/[id]', params: { id } });
  if (blocked)
    return (
      <RetryLine testID="projects-worker" onPress={() => openWorker(blocked.server.id)}>
        {blocked.server.label + ' needs pairing. Pair again'}
      </RetryLine>
    );
  if (!empty) return null;
  if (workers.length && disconnected.length === workers.length)
    return disconnected.map(({ server }) => (
      <RetryLine key={server.id} testID={'connect-' + server.id} onPress={() => openWorker(server.id)}>
        {'Connect ' + server.label}
      </RetryLine>
    ));
  return (
    <Text testID="projects-empty" className="px-5 pb-4 text-mv-15 text-mv-text-2">
      {emptyCopy(workers)}
    </Text>
  );
}
