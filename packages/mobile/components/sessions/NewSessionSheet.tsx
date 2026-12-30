import { useRowDetails } from '../ui/use-row-details';
import { SheetOptions } from '../ui/sheet-options';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useUniwind } from 'uniwind';
import { FolderOpen, ChevronRight } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT, MV_MONO } from '../../theme/tokens';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Divider } from '../ui/group';

export interface NewSessionProject {
  id: string;
  name: string;
  path: string;
}

interface NewSessionSheetProps {
  visible: boolean;
  onClose: () => void;
  projects: NewSessionProject[];
  /** Tapping a project opens a draft session in it immediately — no confirm step, no daemon chat yet. */
  onSelect: (id: string) => void;
  testID?: string;
}

export function NewSessionSheet({
  visible,
  onClose,
  projects,
  onSelect,
  testID = 'new-session-sheet',
}: NewSessionSheetProps) {
  return (
    <Sheet
      testID={testID}
      visible={visible}
      onClose={onClose}
      scroll
      header={<SheetTitle title="New session" onClose={onClose} testID={`${testID}-title`} />}
    >
      <Text
        className="uppercase text-mv-text-3"
        style={{ fontSize: 13, letterSpacing: 0.03 * 13, paddingHorizontal: 36, paddingTop: 2, paddingBottom: 7 }}
      >
        Project
      </Text>

      <View className="mx-5 overflow-hidden rounded-r11 border-hairline border-mv-border bg-mv-content">
        <SheetOptions
          key={String(visible)}
          items={projects}
          noun="projects"
          name={(p) => p.name}
          select={(p) => onSelect(p.id)}
        >
          {(p, i, choose) => (
            <View key={p.id}>
              {i > 0 ? <Divider /> : null}
              <ProjectRow p={p} testID={testID} choose={choose} />
            </View>
          )}
        </SheetOptions>
      </View>
    </Sheet>
  );
}

function ProjectRow({ p, testID, choose }: { p: NewSessionProject; testID: string; choose: () => void }) {
  const { details, lines } = useRowDetails(`${p.name}, ${p.path}`);
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <Pressable
      testID={`${testID}-project-${p.id}`}
      accessibilityRole="button"
      {...details}
      onPress={choose}
      className="flex-row items-center"
      style={{ paddingVertical: 11, paddingHorizontal: 14, gap: 12 }}
    >
      <FolderOpen size={19} color={t.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={lines} className="text-mv-text" style={{ fontSize: 16, fontWeight: '500' }}>
          {p.name}
        </Text>
        <Text
          numberOfLines={lines}
          className="text-mv-text-3"
          style={{ fontSize: 12, marginTop: 1, fontFamily: MV_MONO }}
        >
          {p.path}
        </Text>
      </View>
      <ChevronRight size={19} color={t.text4} />
    </Pressable>
  );
}
