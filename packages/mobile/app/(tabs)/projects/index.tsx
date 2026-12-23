import { useMemo } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { ProjectGroupList } from '../../../components/projects/ProjectGroupList';
import { Group, GroupRow } from '../../../components/ui/group';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import { useSharedDirectoryPolling } from '../../../hooks/useSharedBots';
import { useWorkerProjects, type Worker } from '../../../hooks/useWorkers';
import { cloudOrigin, useCloudAccount } from '../../../lib/cloud/account';
import { projectGroups } from '../../../lib/project-groups';
import { refreshSharedDirectory } from '../../../lib/shared-bots/directory';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

function Connections({ workers }: { workers: Worker[] }) {
  const account = useCloudAccount((s) => s.account);
  const ended = useCloudAccount((s) => s.ended);
  const cloud = cloudOrigin() !== null;
  const connected = workers.filter(({ state }) => state === 'connected').length;
  return (
    <Group testID="projects-connections">
      <GroupRow
        label="Workers"
        value={workers.length ? `${connected} of ${workers.length} connected` : 'None paired'}
        chevron
        last={!cloud}
        testID="projects-open-workers"
        onPress={() => router.push('/workers')}
      />
      {cloud && (
        <GroupRow
          label="Mainframe Cloud"
          value={account ? account.profile.name : ended ? 'Signed out' : 'Sign in'}
          chevron
          last
          testID="projects-open-cloud"
          onPress={() => router.push('/cloud')}
        />
      )}
    </Group>
  );
}

function RetryLine({ children, onPress, testID }: { children: string; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} className="min-h-11 px-5 pb-4">
      <Text className="text-mv-15 text-mv-text">{children}</Text>
    </Pressable>
  );
}

function emptyCopy(workers: Worker[]) {
  if (!workers.length) return 'Pair a worker to see its projects.';
  return workers.every(({ state }) => state === 'disconnected')
    ? 'Connect a worker to see its projects.'
    : 'No projects yet. Create one in Mainframe on your computer.';
}

export default function ProjectsScreen() {
  const { workers, loading, incomplete, refresh } = useWorkerProjects();
  const shared = useSharedDirectoryPolling();
  const groups = useMemo(() => projectGroups(workers, shared.projects), [workers, shared.projects]);
  const refreshAll = () => {
    refresh();
    void refreshSharedDirectory();
  };
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large title="Projects" />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refreshAll} />}
      >
        <Connections workers={workers} />
        {incomplete && (
          <RetryLine testID="projects-retry" onPress={refresh}>
            Some conversations couldn’t load. Tap to retry.
          </RetryLine>
        )}
        {shared.account && shared.status === 'failed' && (
          <RetryLine testID="shared-projects-retry" onPress={() => void refreshSharedDirectory()}>
            Shared projects couldn’t load. Tap to retry.
          </RetryLine>
        )}
        {!loading && !incomplete && groups.length === 0 && (
          <Text testID="projects-empty" className="px-5 pb-4 text-mv-15 text-mv-text-2">
            {emptyCopy(workers)}
          </Text>
        )}
        {groups.map((group) => (
          <ProjectGroupList key={group.key} group={group} showWorker={workers.length > 1} />
        ))}
      </ScrollView>
    </View>
  );
}
