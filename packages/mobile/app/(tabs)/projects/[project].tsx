import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { ProjectGroupList } from '../../../components/projects/ProjectGroupList';
import { NewSessionButton } from '../../../components/projects/NewSessionButton';
import { useProjectDirectory } from '../../../components/projects/useProjectDirectory';
import { NavBar } from '../../../components/ui/nav-bar';
import { Text } from '../../../components/ui/text';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

export default function ProjectScreen() {
  const { project } = useLocalSearchParams<{ project: string }>();
  const { groups, refreshControl, loading } = useProjectDirectory();
  const current = groups.find((g) => g.key === project);

  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar
        back="Projects"
        title={current?.name ?? 'Project'}
        sub={current?.shared.length ? 'Shared' : undefined}
        onBackPress={() => router.back()}
        trailing={current && <NewSessionButton group={current} />}
      />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={refreshControl}
      >
        {current ? (
          <ProjectGroupList group={current} />
        ) : (
          !loading && <Text className="px-5 text-mv-15 text-mv-text-2">Project unavailable. Pull to retry.</Text>
        )}
      </ScrollView>
    </View>
  );
}
