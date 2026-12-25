import { useState } from 'react';
import { Pressable } from 'react-native';
import { router } from 'expo-router';
import type { Chat } from '@qlan-ro/mainframe-types';
import { archiveSessionWithConfirm, togglePin } from '../../lib/archive-session';
import { Menu, type MenuRow } from '../ui/menu';
import { Text } from '../ui/text';
import { RenameSessionSheet } from '../sessions/RenameSessionSheet';

export function SessionMenu({ chat, onSearch }: { chat?: Chat; onSearch?: () => void }) {
  const [anchor, setAnchor] = useState<number>();
  const [rename, setRename] = useState(false);
  const rows: MenuRow[] = [];
  if (onSearch) rows.push({ label: 'Find in chat', onPress: onSearch });
  if (chat && !chat.moved && chat.status !== 'archived' && !chat.delegation) {
    if (!chat.temporary)
      rows.push(
        { label: 'Rename', onPress: () => setRename(true) },
        { label: chat.pinned ? 'Unpin' : 'Pin', onPress: () => togglePin(chat.id) },
      );
    rows.push(
      {
        label: 'Open in sandbox',
        onPress: () => router.push({ pathname: '/sandbox', params: { projectId: chat.projectId, chatId: chat.id } }),
      },
      {
        label: chat.temporary ? 'Discard' : 'Archive',
        danger: chat.temporary,
        onPress: () =>
          archiveSessionWithConfirm(
            chat,
            () => {},
            () => router.dismissTo('/(tabs)/sessions'),
          ),
      },
    );
  }
  if (!rows.length) return null;
  return (
    <>
      <Pressable
        accessibilityLabel="Session menu"
        accessibilityRole="button"
        className="h-11 w-11 items-center justify-center"
        onPress={(e) => setAnchor(e.nativeEvent?.pageY ?? 60)}
      >
        <Text className="text-mv-20 text-mv-accent-ink">•••</Text>
      </Pressable>
      {anchor !== undefined && <Menu visible anchorPageY={anchor} rows={rows} onClose={() => setAnchor(undefined)} />}
      {rename && chat && <RenameSessionSheet visible chat={chat} onClose={() => setRename(false)} />}
    </>
  );
}
