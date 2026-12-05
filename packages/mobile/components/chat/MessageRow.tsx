import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { DisplayMessage, DisplayContent } from '@qlan-ro/mainframe-types';
import { useColorScheme } from 'nativewind';
import { Text } from '../ui/text';
import { Spin } from '../ui/spin';
import { MV_LIGHT, MV_DARK, hexAlpha } from '../../theme/tokens';
import type { ForkPoint } from '../../lib/fork-point';
import type { QueuedDraft } from './composer/queued-draft';
import { transcriptBenchEnabled, transcriptProbe } from '../../gallery/transcript-bench/probe';
import { router } from 'expo-router';
import { UserTurn } from './UserTurn';
import { AssistantMessage } from './AssistantMessage';
import { SkillLoadedCard } from './tools/SkillLoadedCard';
import { CompactionPill } from './tools/CompactionPill';
import { ProviderSwitchPill } from './tools/ProviderSwitchPill';
import { parseProviderSwitchMarker } from '../../lib/chat-segments';
import { CompactAssistantMessage } from './compact/CompactAssistantMessage';

function openChat(chatId: string): void {
  router.push(`/chat/${chatId}`);
}

export interface MessageRowActions {
  onEditQueued?: (messageId: string, text: string) => void;
  onCopyQueued?: (draft: QueuedDraft) => void;
  onCancelQueued?: (messageId: string) => void;
  /** Forks at the settled turn boundary shown by the row. */
  onFork?: (point: ForkPoint) => Promise<void>;
}

interface MessageRowProps extends MessageRowActions {
  message: DisplayMessage;
  adapterId?: string;
  highlighted: boolean;
  /** The assistant turn the chat is still running. */
  live: boolean;
  /** Draw assistant turns as Compact rows. */
  compact: boolean;
  forkBefore?: string | null;
}

// Re-rendering every mounted row during streaming can stall the JS thread.
export const MessageRow = memo(function MessageRow({
  message,
  adapterId,
  highlighted,
  live,
  compact,
  forkBefore,
  onEditQueued,
  onCopyQueued,
  onCancelQueued,
  onFork,
}: MessageRowProps) {
  if (transcriptBenchEnabled) transcriptProbe.current?.row(message.id);
  const point: ForkPoint | undefined =
    forkBefore === undefined
      ? undefined
      : forkBefore === null
        ? { kind: 'current' }
        : { kind: 'before', messageId: forkBefore };
  const row = (
    <Highlighted active={highlighted}>
      <MessageItem
        message={message}
        adapterId={adapterId}
        live={live}
        compact={compact}
        onEditQueued={onEditQueued}
        onCopyQueued={onCopyQueued}
        onCancelQueued={onCancelQueued}
        onFork={onFork && point ? () => onFork(point) : undefined}
      />
    </Highlighted>
  );
  return transcriptBenchEnabled ? <MeasuredRow id={message.id}>{row}</MeasuredRow> : row;
});

function MeasuredRow({ id, children }: { id: string; children: React.ReactNode }) {
  useEffect(() => transcriptProbe.current?.mount(id), [id]);
  return <View onLayout={() => transcriptProbe.current?.layout()}>{children}</View>;
}

/** Tints the message holding the active find hit; every other row renders untouched. */
function Highlighted({ active, children }: { active: boolean; children: React.ReactNode }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  if (!active) return <>{children}</>;
  return (
    <View testID="mf-find-highlight" style={{ backgroundColor: hexAlpha(t.accent, 0.12), paddingVertical: 4 }}>
      {children}
    </View>
  );
}

function MessageItem({
  message,
  adapterId,
  live,
  compact,
  onEditQueued,
  onCopyQueued,
  onCancelQueued,
  onFork,
}: {
  message: DisplayMessage;
  adapterId?: string;
  live: boolean;
  compact: boolean;
  onEditQueued?: (messageId: string, text: string) => void;
  onCopyQueued?: (draft: QueuedDraft) => void;
  onCancelQueued?: (messageId: string) => void;
  onFork?: () => Promise<void>;
}) {
  switch (message.type) {
    case 'user':
      return (
        <UserTurn
          messageId={message.id}
          chatId={message.chatId}
          delivery={typeof message.metadata?.queueDelivery === 'string' ? message.metadata.queueDelivery : undefined}
          blocked={message.metadata?.queueBlocked === true}
          content={message.content}
          isQueued={!!message.metadata?.queued}
          pauseReason={typeof message.metadata?.pauseReason === 'string' ? message.metadata.pauseReason : undefined}
          onCopyQueued={onCopyQueued}
          attachmentIds={
            Array.isArray(message.metadata?.queueAttachmentIds)
              ? message.metadata.queueAttachmentIds.filter((id): id is string => typeof id === 'string')
              : undefined
          }
          onEditQueued={onEditQueued ? (text) => onEditQueued(message.id, text) : undefined}
          onCancelQueued={onCancelQueued ? () => onCancelQueued(message.id) : undefined}
          onOpenChat={openChat}
        />
      );
    case 'assistant':
      return compact ? (
        <CompactAssistantMessage message={message} adapterId={adapterId} onFork={onFork} live={live} />
      ) : (
        <AssistantMessage content={message.content} adapterId={adapterId} onFork={onFork} live={live} />
      );
    case 'error':
      return <ErrorRow message={message} />;
    case 'system': {
      // The divider's plain-text fallback label rides in `content`; the marker replaces it, never joins it.
      const switchMarker = parseProviderSwitchMarker(message.metadata?.providerSwitch);
      if (switchMarker) return <ProviderSwitchPill marker={switchMarker} />;
      const skillBlock = message.content.find(
        (c): c is Extract<DisplayContent, { type: 'skill_loaded' }> => c.type === 'skill_loaded',
      );
      if (skillBlock) {
        return (
          <SkillLoadedCard
            skillName={skillBlock.skillName}
            path={skillBlock.path}
            content={skillBlock.content}
            retainId={message.id}
          />
        );
      }
      if (message.content.some((c) => c.type === 'compaction')) {
        return <CompactionPill />;
      }
      return <SystemRow message={message} />;
    }
    default:
      return null;
  }
}

function ErrorRow({ message }: { message: DisplayMessage }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="px-4">
      <View
        style={{
          backgroundColor: t.chipBg,
          borderWidth: 0.5,
          borderColor: t.red,
          borderRadius: 11,
          paddingHorizontal: 12,
          paddingVertical: 8,
        }}
      >
        {message.content.map((c, i) => (
          <Text key={i} style={{ color: t.red, fontSize: 14, lineHeight: 20 }}>
            {'message' in c ? c.message : 'text' in c ? c.text : ''}
          </Text>
        ))}
      </View>
    </View>
  );
}

function SystemRow({ message }: { message: DisplayMessage }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="items-center py-2 px-4">
      {message.content.map((c, i) => (
        <Text
          key={i}
          style={{
            color: t.text3,
            fontSize: 12,
            lineHeight: 16,
            textAlign: 'center',
          }}
        >
          {'text' in c ? c.text : ''}
        </Text>
      ))}
    </View>
  );
}

function formatElapsed(s: number): string {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function WorkingRow({ stopping = false }: { stopping?: boolean }) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <View className="flex-row items-center px-4 py-2" style={{ gap: 8 }}>
      <Spin size={14} />
      <Text style={{ color: t.text3, fontSize: 14 }}>{stopping ? 'Stopping…' : 'Working…'}</Text>
      <Text style={{ color: t.text3, fontSize: 14, fontVariant: ['tabular-nums'] }}>{formatElapsed(elapsed)}</Text>
    </View>
  );
}
