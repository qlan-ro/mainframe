import { useRef, type ComponentRef } from 'react';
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
import { useTabPage } from '../../../store/tab-scroll';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

interface FixLineProps {
  message: string;
  action: string;
  /** Nothing is broken, so no red dot: the worker is off by choice. */
  quiet?: boolean;
  onPress: () => void;
  testID: string;
}

function FixLine({ message, action, quiet, onPress, testID }: FixLineProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${message}. ${action}`}
      onPress={onPress}
      className="mb-2 min-h-11 flex-row items-center gap-2 px-8"
    >
      {!quiet && <View className="size-2 rounded-full bg-mv-red" />}
      <Text className="min-w-0 flex-1 text-mv-15 text-mv-text">{message}</Text>
      <Text className="text-mv-15 font-semibold text-mv-accent-ink">{action}</Text>
    </Pressable>
  );
}

function retryCopy(workers: Worker[], incomplete: boolean) {
  const [offline, ...others] = workers.filter(({ state }) => state === 'offline');
  if (offline && others.length) return `${others.length + 1} workers are offline`;
  if (offline) return `${offline.server.label} is offline`;
  return incomplete && 'Some conversations couldn’t load';
}

function emptyCopy(workers: Worker[]) {
  if (!workers.length) return 'Add a worker to see its projects.';
  return 'No projects yet. Create one in Mainframe on your computer.';
}

export default function ProjectsScreen() {
  const { workers, loading, incomplete, refresh, groups, shared, refreshControl } = useProjectDirectory();
  const select = (project: string) => router.push({ pathname: '/(tabs)/projects/[project]', params: { project } });
  const ended = useCloudAccount((s) => s.ended);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const { compact, ...scroll } = useTabPage('projects', () => list.current?.scrollTo({ y: 0 }));
  const retry = retryCopy(workers, incomplete);
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large compact={compact} title="Projects" />
      <ScrollView
        ref={list}
        {...scroll}
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        <WorkerActions workers={workers} empty={!groups.length && !loading && !retry} />
        {ended && (
          <FixLine
            testID="projects-cloud"
            message="Signed out of Mainframe Cloud"
            action="Sign in"
            onPress={() => openScreen('/cloud')}
          />
        )}
        {retry && <FixLine testID="projects-retry" message={retry} action="Retry" onPress={refresh} />}
        {shared.account && shared.status === 'failed' && (
          <FixLine
            testID="shared-projects-retry"
            message="Shared projects couldn’t load"
            action="Retry"
            onPress={() => void refreshSharedDirectory()}
          />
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
      <FixLine
        testID="projects-worker"
        message={`${blocked.server.label} must be paired again`}
        action="Pair again"
        onPress={() => openWorker(blocked.server.id)}
      />
    );
  if (!empty) return null;
  if (workers.length && disconnected.length === workers.length)
    return disconnected.map(({ server }) => (
      <FixLine
        key={server.id}
        quiet
        testID={'connect-' + server.id}
        message={`${server.label} is disconnected`}
        action="Connect"
        onPress={() => openWorker(server.id)}
      />
    ));
  return (
    <Text testID="projects-empty" className="px-5 pb-4 text-mv-15 text-mv-text-2">
      {emptyCopy(workers)}
    </Text>
  );
}
