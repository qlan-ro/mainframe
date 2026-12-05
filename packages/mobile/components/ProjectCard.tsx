import { View, Pressable } from 'react-native';
import { Text } from './ui/text';
import { FolderOpen, GitBranch, ChevronRight } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import type { Project } from '@qlan-ro/mainframe-types';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../theme/tokens';
import { Divider } from './ui/group';

interface ProjectCardProps {
  project: Project;
  sessionCount: number;
  /** Omitted while loading, null for a non-git project — both hide the chip rather than guess a name. */
  branch?: string | null;
  last?: boolean;
  onPress: () => void;
  testID?: string;
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function ProjectCard({
  project,
  sessionCount,
  branch,
  last,
  onPress,
  testID = 'project-row',
}: ProjectCardProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <>
      <Pressable testID={testID} onPress={onPress} className="flex-row items-center gap-3 px-3.5 py-3">
        <View
          className="h-10 w-10 items-center justify-center rounded-r11"
          style={{ backgroundColor: `${t.accent}1a` }}
        >
          <FolderOpen size={19} color={t.accent} />
        </View>
        <View className="min-w-0 flex-1">
          <Text
            testID={`${testID}-name`}
            numberOfLines={1}
            className="text-mv-16 font-semibold text-mv-text"
            style={{ letterSpacing: -0.2 }}
          >
            {project.name}
          </Text>
          <View className="mt-0.5 flex-row items-center gap-2.5">
            {branch ? (
              <View className="flex-row items-center gap-1">
                <GitBranch size={12} color={t.text3} />
                <Text
                  testID={`${testID}-branch`}
                  numberOfLines={1}
                  className="text-mv-12 text-mv-text-3"
                  style={{ fontFamily: MV_MONO }}
                >
                  {branch}
                </Text>
              </View>
            ) : null}
            <Text className="text-mv-13 text-mv-text-3">
              {sessionCount} {sessionCount === 1 ? 'session' : 'sessions'}
            </Text>
          </View>
        </View>
        <View className="flex-row items-center gap-1.5">
          <Text className="text-mv-14 text-mv-text-3">{formatRelativeTime(project.lastOpenedAt)}</Text>
          <ChevronRight size={15} color={t.text4} />
        </View>
      </Pressable>
      {!last ? <Divider inset={66} /> : null}
    </>
  );
}
