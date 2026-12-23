import { ScrollView } from 'react-native';
import { NavBar } from '../../components/ui/nav-bar';
import { ProjectGroupList } from '../../components/projects/ProjectGroupList';
import { MV_PROJECT_GROUPS } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryProjects() {
  useForceColorScheme('light');

  if (!__DEV__) return null;

  return (
    <ScrollView testID="gallery-projects" className="flex-1 bg-mv-window-bg">
      <NavBar testID="gallery-projects-nav-bar" large title="Projects" />
      {MV_PROJECT_GROUPS.map((group) => (
        <ProjectGroupList key={group.key} group={group} showWorker />
      ))}
    </ScrollView>
  );
}
