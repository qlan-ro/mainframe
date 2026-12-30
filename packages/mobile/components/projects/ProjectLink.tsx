import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Eye, EyeOff, Pin, PinOff } from 'lucide-react-native';
import { OTHER, type ProjectGroup } from '../../lib/project-groups';
import { useProjectPlaces } from '../../store/project-places';
import { useTrayTheme } from '../chat/activity/ComposerTray';
import { FadingName } from '../ui/fading-name';
import { Menu } from '../ui/menu';
import { Text } from '../ui/text';

function offlineNote({ targets, rows }: ProjectGroup) {
  const offline = [...targets, ...rows].filter(({ worker }) => worker.state === 'offline');
  const names = [...new Set(offline.map(({ worker }) => worker.server.label))];
  if (names.length > 1) return `${names.length} workers are offline`;
  return names[0] && `${names[0]} is offline`;
}

/** A project's name: a tap opens it, holding it pins or hides it. */
export function ProjectLink({ group, select }: { group: ProjectGroup; select: (key: string) => void }) {
  const { key, name } = group;
  const [held, setHeld] = useState(false);
  const pinned = useProjectPlaces((s) => s.pinned.includes(key));
  const hidden = useProjectPlaces((s) => s.hidden.includes(key));
  const toggle = useProjectPlaces((s) => s.toggle);
  const t = useTrayTheme();
  const icon = { size: 18, color: t.text3 };
  const [PinIcon, HideIcon] = [pinned ? PinOff : Pin, hidden ? Eye : EyeOff];
  const note = [group.shared.length > 0 && 'Shared', offlineNote(group)].filter(Boolean).join(' · ');
  const hold = key === OTHER ? undefined : () => setHeld(true);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[name, pinned && 'Pinned', note].filter(Boolean).join(', ')}
        accessibilityActions={hold && [{ name: 'more', label: 'More actions' }]}
        onAccessibilityAction={hold}
        className="min-h-11 flex-row items-center gap-3 px-4"
        onPress={() => select(key)}
        onLongPress={hold}
      >
        {pinned && <Pin size={14} color={t.text3} />}
        <FadingName fill className="text-mv-16 font-semibold text-mv-text">
          {name}
        </FadingName>
        {note !== '' && (
          <Text numberOfLines={1} className="max-w-[60%] text-mv-13 text-mv-text-3">
            {note}
          </Text>
        )}
      </Pressable>
      <Menu
        testID="project-menu"
        visible={held}
        onClose={() => setHeld(false)}
        card={
          <View className="self-start rounded-xl bg-mv-content px-4 py-3">
            <Text className="text-mv-16 font-semibold text-mv-text">{name}</Text>
          </View>
        }
        rows={[
          { label: pinned ? 'Unpin' : 'Pin', icon: <PinIcon {...icon} />, onPress: () => toggle(key, 'pinned') },
          {
            label: hidden ? 'Show in the list' : 'Hide',
            icon: <HideIcon {...icon} />,
            onPress: () => toggle(key, 'hidden'),
          },
        ]}
      />
    </>
  );
}
