import { useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { Bot, X } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { cancelAgentOutboxEntry } from '../../lib/api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';

/** `1 message from "Planner" after this turn`, or a sender count when several wait. */
export function outboxHeadline(entries: readonly AgentOutboxEntry[], titleOf: (chatId: string) => string): string {
  const senders = new Set(entries.map((e) => e.fromChatId));
  const messages = `${entries.length} ${entries.length === 1 ? 'message' : 'messages'}`;
  const first = entries[0];
  const from = senders.size === 1 && first != null ? titleOf(first.fromChatId) : `${senders.size} chats`;
  return `${messages} from ${from} after this turn`;
}

/**
 * Above the composer: messages the daemon holds for this chat until its turn
 * ends (another agent's `chat_send`, a delegated task's result). Each can be
 * dismissed before delivery. Server-authoritative: the DELETE is fired and the
 * `chat.updated` that follows removes the row.
 */
export function AgentOutboxChip({ chatId }: { chatId: string }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const chats = useChatsStore((s) => s.chats);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const chat = chats.find((c) => c.id === chatId);
  const entries = chat?.agentOutbox ?? [];
  if (entries.length === 0) return null;

  const titleOf = (id: string) => `"${chats.find((c) => c.id === id)?.title ?? 'another chat'}"`;

  const dismiss = async (entryId: string) => {
    setPending((prev) => new Set(prev).add(entryId));
    try {
      await cancelAgentOutboxEntry(chatId, entryId);
    } catch (err) {
      console.warn('[chat] cancelAgentOutboxEntry failed', err);
      showToast('That message was already sent');
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
    }
  };

  return (
    <View
      testID="chat-agent-outbox"
      style={{
        marginHorizontal: 12,
        marginTop: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        gap: 4,
        borderRadius: 13,
        backgroundColor: t.raised,
        borderWidth: 0.5,
        borderColor: t.border,
      }}
    >
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Bot size={13} color={t.text3} />
        <Text numberOfLines={1} style={{ flex: 1, color: t.text3, fontSize: 12.5, fontWeight: '600' }}>
          {outboxHeadline(entries, titleOf)}
        </Text>
      </View>
      {entries.map((entry) => (
        <View key={entry.entryId} className="flex-row items-center" style={{ gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: t.text2, fontSize: 13 }}>
            {entry.preview}
          </Text>
          <Pressable
            testID={`chat-agent-outbox-dismiss-${entry.entryId}`}
            accessibilityLabel="Don't send this message"
            disabled={pending.has(entry.entryId)}
            hitSlop={8}
            onPress={() => void dismiss(entry.entryId)}
            style={{ opacity: pending.has(entry.entryId) ? 0.4 : 1 }}
          >
            <X size={15} color={t.text3} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}
