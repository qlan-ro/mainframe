import { View, Pressable, FlatList } from 'react-native';
import { Text } from '../ui/text';
import { Zap, Wrench, FileText, Bot, MessageSquare } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, MV_SHADOWS, MV_ADAPTERS, MV_MONO } from '../../theme/tokens';
import type { MVTheme } from '../../theme/tokens';
import type { PickerItem } from '../../hooks/useContextPicker';

interface ContextPickerListProps {
  items: PickerItem[];
  onSelect: (item: PickerItem) => void;
}

function iconFor(item: PickerItem, t: MVTheme): { Icon: LucideIcon; color: string } {
  switch (item.type) {
    case 'skill':
      return { Icon: Zap, color: t.accent };
    case 'command':
      return { Icon: Wrench, color: t.text3 };
    case 'file':
      return { Icon: FileText, color: t.accent };
    case 'agent':
      return { Icon: Bot, color: MV_ADAPTERS.opencode!.c };
    case 'chat':
      return { Icon: MessageSquare, color: t.text3 };
  }
}

function labelFor(item: PickerItem): string {
  switch (item.type) {
    case 'skill':
      return `/${item.invocationName}`;
    case 'command':
      return `/${item.name}`;
    case 'file':
      return `@${item.path}`;
    case 'agent':
      return `@${item.name}`;
    case 'chat':
      return `@${item.title}`;
  }
}

function badgeFor(item: PickerItem): string | null {
  switch (item.type) {
    case 'skill':
      return item.scope;
    case 'command':
      return item.source;
    case 'agent':
      return item.scope;
    case 'file':
    case 'chat':
      return null;
  }
}

function descFor(item: PickerItem): string | undefined {
  return item.type === 'file' ? undefined : item.description;
}

function PickerRow({ item, first, onSelect }: { item: PickerItem; first: boolean; onSelect: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const { Icon, color } = iconFor(item, t);
  const badge = badgeFor(item);
  const desc = descFor(item);

  return (
    <Pressable
      testID={`context-picker-row-${item.type}-${item.name}`}
      accessibilityRole="button"
      onPress={onSelect}
      className="flex-row items-center"
      style={{
        gap: 10,
        paddingHorizontal: 13,
        paddingVertical: 9,
        minHeight: 44,
        borderTopWidth: first ? 0 : 0.5,
        borderTopColor: t.hairline,
        backgroundColor: first ? t.selBg : 'transparent',
      }}
    >
      <Icon color={color} size={15} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Text
            numberOfLines={1}
            // The end of a path tells two files apart.
            ellipsizeMode={item.type === 'file' ? 'head' : 'tail'}
            style={{ flexShrink: 1, color: t.text, fontSize: 13, fontWeight: '600', fontFamily: MV_MONO }}
          >
            {labelFor(item)}
          </Text>
          {badge ? (
            <View style={{ backgroundColor: t.chipBg, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
              <Text style={{ color: t.text3, fontSize: 12, fontWeight: '600' }}>{badge}</Text>
            </View>
          ) : null}
        </View>
        {desc ? (
          <Text numberOfLines={1} style={{ color: t.text3, fontSize: 12, marginTop: 1 }}>
            {desc}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function ContextPickerList({ items, onSelect }: ContextPickerListProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const shadow = MV_SHADOWS[t.name];

  if (items.length === 0) return null;

  return (
    <View
      testID="context-picker"
      style={{
        maxHeight: 240,
        marginLeft: 58,
        marginRight: 12,
        marginBottom: 2,
        borderRadius: 13,
        backgroundColor: t.popBg,
        borderWidth: 0.5,
        borderColor: t.border,
        overflow: 'hidden',
        shadowColor: shadow.shadowColor,
        shadowOffset: shadow.shadowOffset,
        shadowOpacity: shadow.shadowOpacity,
        shadowRadius: shadow.shadowRadius,
      }}
    >
      <FlatList
        data={items}
        keyExtractor={(item, idx) => `${item.type}-${item.name}-${idx}`}
        renderItem={({ item, index }) => <PickerRow item={item} first={index === 0} onSelect={() => onSelect(item)} />}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}
