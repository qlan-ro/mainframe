import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ProjectGroupList } from '../../../components/projects/ProjectGroupList';
import { ProjectStart } from '../../../components/projects/ProjectOverview';
import { useProjectDirectory } from '../../../components/projects/useProjectDirectory';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

export default function ProjectScreen() {
  const { project } = useLocalSearchParams<{ project: string }>();
  const { groups, workers, refreshControl, loading } = useProjectDirectory();
  const current = groups.find((g) => g.key === project);

  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back="Projects" title={current?.name ?? 'Project'} onBackPress={() => router.back()} />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        {current ? (
          <>
            <ProjectStart group={current} />
            <ProjectGroupList group={current} showWorker={workers.length > 1} />
          </>
        ) : (
          !loading && <Text className="px-5 text-mv-15 text-mv-text-2">Project unavailable. Pull to retry.</Text>
        )}
      </ScrollView>
    </View>
  );
}
