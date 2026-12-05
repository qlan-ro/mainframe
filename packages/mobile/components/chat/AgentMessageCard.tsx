import type { ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { useColorScheme } from 'nativewind';
import { Bot, ListChecks, TriangleAlert } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { useChatsStore } from '../../store/chats';
import { MarkdownText } from './MarkdownText';
import type { AgentMessage, ParsedAgentText, TaskResultMarker } from '../../lib/agent-message';

const KIND_LABELS: Record<AgentMessage['kind'], string> = {
  send: 'Message from',
  launch: 'Started by',
  task: 'Task from',
  dropped: 'Message not delivered',
};

interface AgentMessageCardProps {
  parsed: ParsedAgentText;
  messageId: string;
  /** Opens a task's chat from its result section. */
  onOpenChat?: (chatId: string) => void;
}

/** A chat's title, or its raw id until the chat is loaded / when it has no title. */
function ChatName({ chatId }: { chatId: string }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const title = useChatsStore((s) => s.chats.find((c) => c.id === chatId)?.title);
  return <Text style={{ color: t.text }}>{title ? title : `chat ${chatId}`}</Text>;
}

function Header({ icon, children, testID }: { icon: ReactNode; children: ReactNode; testID?: string }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID={testID}
      className="flex-row items-center"
      style={{ gap: 7, paddingHorizontal: 13, paddingVertical: 8, backgroundColor: t.raised }}
    >
      {icon}
      <Text numberOfLines={1} style={{ flex: 1, color: t.text3, fontSize: 12.5, fontWeight: '600' }}>
        {children}
      </Text>
    </View>
  );
}

function Body({ text }: { text: string }) {
  return (
    <View style={{ paddingHorizontal: 13, paddingVertical: 10 }}>
      <MarkdownText text={text} />
    </View>
  );
}

function TaskResultSection({
  result,
  last,
  onOpenChat,
}: {
  result: TaskResultMarker;
  last: boolean;
  onOpenChat?: (chatId: string) => void;
}) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const header = (
    <Header icon={<ListChecks size={14} color={t.text3} />}>
      Task result · {result.status.replace(/_/g, ' ')} · <ChatName chatId={result.chatId} />
    </Header>
  );
  return (
    <View
      testID={`agent-task-result-${result.taskId}`}
      style={{ borderBottomWidth: last ? 0 : 0.5, borderBottomColor: t.border }}
    >
      {onOpenChat ? (
        <Pressable
          testID={`agent-task-result-open-${result.taskId}`}
          accessibilityRole="button"
          accessibilityLabel="Open task chat"
          onPress={() => onOpenChat(result.chatId)}
        >
          {header}
        </Pressable>
      ) : (
        header
      )}
      {result.body ? <Body text={result.body} /> : null}
    </View>
  );
}

/**
 * A user turn another agent wrote through the orchestration MCP server, as a
 * left-aligned titled card — never the user's own right-aligned bubble. A
 * `dropped` kind is a delivery notice: its `fromChatId` is the chat the send was
 * headed to, so the header names only the notice.
 */
export function AgentMessageCard({ parsed, messageId, onOpenChat }: AgentMessageCardProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  let content: ReactNode;
  if (parsed.type === 'task-results') {
    content = parsed.results.map((result, i) => (
      <TaskResultSection
        key={result.taskId}
        result={result}
        last={i === parsed.results.length - 1}
        onOpenChat={onOpenChat}
      />
    ));
  } else if (parsed.message.kind === 'dropped') {
    content = (
      <>
        <Header icon={<TriangleAlert size={14} color={t.red} />} testID="agent-message-header">
          {KIND_LABELS.dropped}
        </Header>
        <Body text={parsed.message.body} />
      </>
    );
  } else {
    content = (
      <>
        <Header icon={<Bot size={14} color={t.text3} />} testID="agent-message-header">
          {KIND_LABELS[parsed.message.kind]} <ChatName chatId={parsed.message.fromChatId} />
        </Header>
        <Body text={parsed.message.body} />
      </>
    );
  }

  return (
    <View className="px-4" style={{ alignItems: 'stretch' }}>
      <View
        testID={`agent-message-card-${messageId}`}
        style={{
          borderRadius: 13,
          borderWidth: 0.5,
          borderColor: t.border,
          backgroundColor: t.content,
          overflow: 'hidden',
        }}
      >
        {content}
      </View>
    </View>
  );
}
