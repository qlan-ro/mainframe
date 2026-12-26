import { Archive, Box, Pin, PinOff, Search, Pencil, Trash2 } from 'lucide-react-native';
import { useChatsStore } from '../../store/chats';
import { useTrayTheme } from './activity/ComposerTray';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { archiveSessionWithConfirm, togglePin } from '../../lib/archive-session';
import { openScreen } from '../../lib/open-screen';
import { Menu, type MenuRow } from '../ui/menu';
import { Text } from '../ui/text';
import { RenameSessionSheet } from '../sessions/RenameSessionSheet';

export function SessionMenu({ chat, onSearch }: { chat?: Chat; onSearch?: () => void }) {
  const [anchor, setAnchor] = useState<number>();
  const [rename, setRename] = useState<Chat>();
  const t = useTrayTheme();
  const icon = { size: 18, color: t.text2 };
  const rows = sessionRows(chat, onSearch, () => setRename(chat), icon, t.red);
  return (
    <>
      {rows.length > 0 && (
        <Pressable
          accessibilityLabel="Session menu"
          accessibilityRole="button"
          className="h-11 w-11 items-center justify-center"
          onPress={(e) => setAnchor(e.nativeEvent?.pageY ?? 60)}
        >
          <Text className="text-mv-20 text-mv-accent-ink">•••</Text>
        </Pressable>
      )}
      {rows.length > 0 && anchor !== undefined && (
        <Menu visible anchorPageY={anchor} rows={rows} onClose={() => setAnchor(undefined)} />
      )}
      {rename && <RenameSessionSheet visible chat={rename} onClose={() => setRename(undefined)} />}
    </>
  );
}

function sessionRows(
  chat: Chat | undefined,
  onSearch: (() => void) | undefined,
  rename: () => void,
  icon: { size: number; color: string },
  red: string,
) {
  const rows: MenuRow[] = [];
  if (onSearch) rows.push({ label: 'Find in chat', icon: <Search {...icon} />, onPress: onSearch });
  if (chat && !chat.moved && chat.status !== 'archived' && !chat.delegation) {
    if (!chat.temporary)
      rows.push(
        { label: 'Rename', icon: <Pencil {...icon} />, onPress: rename },
        {
          label: chat.pinned ? 'Unpin' : 'Pin',
          icon: chat.pinned ? <PinOff {...icon} /> : <Pin {...icon} />,
          onPress: () => togglePin(chat.id),
        },
      );
    rows.push(
      {
        label: 'Open in sandbox',
        icon: <Box {...icon} />,
        onPress: () => router.push({ pathname: '/sandbox', params: { projectId: chat.projectId, chatId: chat.id } }),
      },
      {
        label: chat.temporary ? 'Discard' : 'Archive',
        danger: chat.temporary,
        icon: chat.temporary ? <Trash2 {...icon} color={red} /> : <Archive {...icon} />,
        onPress: () =>
          archiveSessionWithConfirm(
            chat,
            () => {},
            () => {
              if (useChatsStore.getState().focusedChatId !== chat.id) return undefined;
              router.dismissTo('/(tabs)/sessions');
              return () => openScreen(`/chat/${chat.id}`);
            },
          ),
      },
    );
  }
  return rows;
}
