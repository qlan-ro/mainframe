import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { openScreen } from '../../../lib/open-screen';
import { ProjectGroupList } from '../../../components/projects/ProjectGroupList';
import { Group, GroupRow } from '../../../components/ui/group';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import { useSharedDirectoryPolling } from '../../../hooks/useSharedBots';
import { useWorkerProjects, type Worker } from '../../../hooks/useWorkers';
import { cloudOrigin, useCloudAccount } from '../../../lib/cloud/account';
import { useCloudSignIn } from '../../../lib/cloud/sign-in';
import { projectGroups } from '../../../lib/project-groups';
import { refreshSharedDirectory } from '../../../lib/shared-bots/directory';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

function useCloudState() {
  const { account, ended } = useCloudAccount();
  const signingIn = useCloudSignIn((s) => s.status === 'waiting');
  if (account) return account.profile.name;
  if (signingIn) return 'Signing in…';
  return ended ? 'Signed out' : 'Sign in';
}

function Connections({ workers }: { workers: Worker[] }) {
  const cloudState = useCloudState();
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
        onPress={() => openScreen('/workers')}
      />
      {cloud && (
        <GroupRow
          label="Mainframe Cloud"
          value={cloudState}
          chevron
          last
          testID="projects-open-cloud"
          onPress={() => openScreen('/cloud')}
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
  if (!workers.length) return 'Pair a worker to see its projects.';
  return workers.every(({ state }) => state === 'disconnected')
    ? 'Connect a worker to see its projects.'
    : 'No projects yet. Create one in Mainframe on your computer.';
}

export default function ProjectsScreen() {
  const { workers, loading, incomplete, refresh } = useWorkerProjects();
  const shared = useSharedDirectoryPolling();
  const groups = useMemo(() => projectGroups(workers, shared.projects), [workers, shared.projects]);
  const retry = retryCopy(workers, incomplete);
  const refreshControl = useRefreshControl(loading, groups.length === 0 && !retry, () => {
    refresh();
    void refreshSharedDirectory();
  });
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large title="Projects" />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        <Connections workers={workers} />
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
        {groups.map((group) => (
          <ProjectGroupList key={group.key} group={group} showWorker={workers.length > 1} />
        ))}
      </ScrollView>
    </View>
  );
}
