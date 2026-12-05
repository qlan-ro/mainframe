import { ScrollView } from 'react-native';
import { NavBar } from '../../components/ui/nav-bar';
import { Group } from '../../components/ui/group';
import { ProjectCard } from '../../components/ProjectCard';
import { MV_PROJECTS, MV_PROJECTS_FULL } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryProjects() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return (
    <ScrollView testID="gallery-projects" className="flex-1 bg-mv-window-bg">
      <NavBar testID="gallery-projects-nav-bar" large title="Projects" />
      <Group testID="gallery-projects-group">
        {MV_PROJECTS_FULL.map((project, i) => (
          <ProjectCard
            key={project.id}
            testID={`gallery-projects-row-${project.id}`}
            project={project}
            sessionCount={MV_PROJECTS[i].sessions}
            last={i === MV_PROJECTS_FULL.length - 1}
            onPress={() => {}}
          />
        ))}
      </Group>
    </ScrollView>
  );
}
