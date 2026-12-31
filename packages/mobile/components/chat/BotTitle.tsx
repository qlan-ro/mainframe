import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, Cpu, Search, Shield } from 'lucide-react-native';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import type { Chat } from '@qlan-ro/mainframe-types';
import { FadingName } from '../ui/fading-name';
import { Menu, type MenuRow } from '../ui/menu';
import { Text } from '../ui/text';
import { useHeaderTheme } from './HeaderFrame';
import { useBotSheet } from './chat-bot';
import { useComposerConfig } from './composer/useComposerConfig';

interface Props {
  name: string;
  project?: string;
  subtitle?: string;
  chat?: Chat;
  /** The chat takes no message, so its model and permissions can't change. */
  readOnly?: boolean;
  onSearch?: () => void;
}

/** A bot's picture and name over its chat, with what its message box leaves out behind them. */
export function BotTitle({ name, project, subtitle, chat, readOnly, onSearch }: Props) {
  const [anchor, setAnchor] = useState<number>();
  const t = useHeaderTheme();
  const settings = chat && !readOnly ? chat : undefined;
  return (
    <View className="min-w-0 flex-1 items-center px-1">
      <Pressable
        testID="chat-bot-name"
        accessibilityRole="button"
        accessibilityLabel={`${placedName(name, project)}, menu`}
        disabled={!settings && !onSearch}
        onPress={(e) => setAnchor(e.nativeEvent?.pageY ?? 60)}
        className="min-h-11 max-w-full flex-row items-center gap-2"
      >
        <BotPicture name={name} />
        <View className="min-w-0 shrink">
          <View className="flex-row items-center gap-1">
            {project && (
              <Text numberOfLines={1} className="shrink text-mv-17 text-mv-text-2">
                {project}
              </Text>
            )}
            {project && <Text className="text-mv-17 text-mv-text-2">/</Text>}
            <FadingName className="text-mv-17 font-semibold text-mv-text">{name}</FadingName>
            {(settings || onSearch) && <ChevronDown size={16} color={t.text3} />}
          </View>
          {subtitle ? (
            <Text numberOfLines={1} className="text-mv-12 text-mv-text-2">
              {subtitle}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {anchor !== undefined && (
        <BotMenu chat={settings} onSearch={onSearch} anchor={anchor} onClose={() => setAnchor(undefined)} />
      )}
    </View>
  );
}

export function BotPicture({ name }: { name: string }) {
  return (
    <View accessible={false} className="size-7 items-center justify-center rounded-full bg-mv-sel-bg">
      <Text className="text-mv-13 font-semibold text-mv-accent-ink">{name.trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

type MenuProps = Pick<Props, 'chat' | 'onSearch'> & { anchor: number; onClose: () => void };

function BotMenu({ chat, onSearch, anchor, onClose }: MenuProps) {
  const t = useHeaderTheme();
  const config = useComposerConfig(chat?.id ?? '');
  const icon = { size: 18, color: t.text2 };
  const rows: MenuRow[] = [];
  if (chat)
    rows.push(
      {
        label: 'Model',
        value: config.modelLabel,
        icon: <Cpu {...icon} />,
        onPress: () => useBotSheet.setState({ view: 'model' }),
      },
      {
        label: 'Permissions',
        value: config.effectivePermissionLabel ?? (config.planMode ? 'Planning' : config.perm.label),
        icon: <Shield {...icon} />,
        onPress: () => useBotSheet.setState({ view: 'perm' }),
      },
    );
  if (onSearch) rows.push({ label: 'Find in chat', icon: <Search {...icon} />, onPress: onSearch });
  return <Menu visible anchorPageY={anchor} width={300} rows={rows} onClose={onClose} />;
}
