import { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, RefreshControl } from 'react-native';
import { Text } from '../../../components/ui/text';
import { router } from 'expo-router';
import { NavBar } from '../../../components/ui/nav-bar';
import { Group, GroupRow } from '../../../components/ui/group';
import { ProjectCard } from '../../../components/ProjectCard';
import { useProjectsStore } from '../../../store/projects';
import { useChatsStore } from '../../../store/chats';
import { getProjectBranch, getProjects } from '../../../lib/api';
import { MV_TAB_BAR_CLEARANCE } from '../../../theme/tokens';

export default function ProjectsScreen() {
  const projects = useProjectsStore((s) => s.projects);
  const setProjects = useProjectsStore((s) => s.setProjects);
  const setActiveProject = useProjectsStore((s) => s.setActiveProject);
  const chats = useChatsStore((s) => s.chats);
  const [refreshing, setRefreshing] = useState(false);
  const [branches, setBranches] = useState<Record<string, string | null>>({});

  useEffect(() => {
    let cancelled = false;
    Promise.all(projects.map(async (p) => [p.id, await getProjectBranch(p.id).catch(() => null)] as const)).then(
      (entries) => {
        if (!cancelled) setBranches(Object.fromEntries(entries));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projects]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await getProjects();
      setProjects(data);
    } catch {
      /* ignore */
    }
    setRefreshing(false);
  }, [setProjects]);

  const sessionCountFor = (projectId: string) => chats.filter((c) => c.projectId === projectId).length;

  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="projects-nav-bar" large title="Projects" />
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <Group testID="projects-bots">
          <GroupRow
            label="Bot conversations"
            chevron
            last
            testID="projects-open-bots"
            onPress={() => router.push('/bots')}
          />
        </Group>
        {projects.length === 0 ? (
          <View testID="projects-empty" className="items-center justify-center py-20">
            <Text className="text-mv-15 text-mv-text-3">No projects found</Text>
          </View>
        ) : (
          <Group testID="projects-group">
            {projects.map((project, i) => (
              <ProjectCard
                key={project.id}
                testID={`projects-row-${project.id}`}
                project={project}
                sessionCount={sessionCountFor(project.id)}
                branch={branches[project.id]}
                last={i === projects.length - 1}
                onPress={() => {
                  setActiveProject(project.id);
                  router.push('/(tabs)/sessions');
                }}
              />
            ))}
          </Group>
        )}
      </ScrollView>
    </View>
  );
}
