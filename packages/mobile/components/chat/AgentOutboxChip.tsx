import { useContext, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Bot, CircleAlert, X } from 'lucide-react-native';
import { FadingName } from '../ui/fading-name';
import { Text } from '../ui/text';
import { ApiRequestError, cancelAgentOutboxEntry, retryAgentOutboxEntry } from '../../lib/api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { outboxHeadline } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';
import {
  HiddenResults,
  ActivityOpen,
  TRAY_ROW_HEIGHT,
  TrayList,
  TrayCard,
  TrayDivider,
  TrayHeader,
  useTrayTheme,
} from './activity/ComposerTray';

function usePendingSet() {
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const run = async (id: string, request: () => Promise<void>) => {
    setPending((prev) => new Set(prev).add(id));
    try {
      await request();
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };
  return { pending, run };
}

function IconAction({
  testID,
  label,
  disabled,
  onPress,
}: {
  testID: string;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTrayTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        width: TRAY_ROW_HEIGHT,
        height: TRAY_ROW_HEIGHT,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <X size={15} color={t.text3} />
    </Pressable>
  );
}

function StalledRow({ chatId, entry, onHide }: { chatId: string; entry: AgentOutboxEntry; onHide: () => void }) {
  const t = useTrayTheme();
  const combined = useContext(ActivityOpen);
  const { pending, run } = usePendingSet();
  const retry = () =>
    run(entry.entryId, () =>
      retryAgentOutboxEntry(chatId, entry.entryId).catch((err: unknown) => {
        console.warn('[chat] retryAgentOutboxEntry failed', err);
        showToast(
          err instanceof ApiRequestError && err.status === 409
            ? 'Task result is still queued'
            : 'Could not retry task result delivery',
        );
      }),
    );
  return (
    <View className="flex-row items-center" style={{ minHeight: TRAY_ROW_HEIGHT, paddingLeft: 12, gap: 8 }}>
      <FadingName fill surface="raised" style={{ color: t.text, fontSize: 14 }}>
        {entry.preview}
      </FadingName>
      {combined && <Text style={{ color: t.amber, fontSize: 12.5, fontWeight: '600' }}>not delivered</Text>}
      <Pressable
        testID={`chat-agent-outbox-retry-${entry.entryId}`}
        accessibilityRole="button"
        accessibilityLabel={`Retry delivering ${entry.preview}`}
        disabled={pending.has(entry.entryId)}
        onPress={() => void retry()}
        style={{
          minHeight: TRAY_ROW_HEIGHT,
          paddingHorizontal: 8,
          justifyContent: 'center',
          opacity: pending.has(entry.entryId) ? 0.4 : 1,
        }}
      >
        <Text style={{ color: t.accentInk, fontSize: 13, fontWeight: '600' }}>Retry</Text>
      </Pressable>
      <IconAction
        testID={`chat-agent-outbox-hide-${entry.entryId}`}
        label={`Hide the notice for ${entry.preview}`}
        onPress={onHide}
      />
    </View>
  );
}

/** Stalled results fold under an amber summary, open at first when there is one, and scroll four rows at a time. */
function StalledResults({
  chatId,
  entries,
  onHide,
}: {
  chatId: string;
  entries: AgentOutboxEntry[];
  onHide: (entryId: string) => void;
}) {
  const t = useTrayTheme();
  const [choice, setChoice] = useState<boolean>();
  const single = entries.length === 1;
  const expanded = useContext(ActivityOpen) ?? choice ?? single;
  const summary = single ? 'Task result not delivered' : `${entries.length} task results not delivered`;
  return (
    <>
      <TrayHeader
        icon={<CircleAlert size={14} color={t.amber} />}
        label={summary}
        labelColor={t.amber}
        expanded={expanded}
        onToggle={() => setChoice(!expanded)}
        toggleTestID="chat-agent-outbox-stalled-toggle"
        accessibilityLabel={`${expanded ? 'Hide' : 'Show'} ${single ? 'undelivered task result' : `${entries.length} undelivered task results`}`}
      />
      {expanded && (
        <TrayList testID="chat-agent-outbox-stalled-list">
          {entries.map((entry) => (
            <View key={entry.entryId}>
              <TrayDivider />
              <StalledRow chatId={chatId} entry={entry} onHide={() => onHide(entry.entryId)} />
            </View>
          ))}
        </TrayList>
      )}
    </>
  );
}

function HeldMessages({ chatId, entries }: { chatId: string; entries: AgentOutboxEntry[] }) {
  const t = useTrayTheme();
  const chats = useChatsStore((s) => s.chats);
  const [local, setExpanded] = useState(false);
  const combined = useContext(ActivityOpen);
  const expanded = combined ?? local;
  const { pending, run } = usePendingSet();
  const titleOf = (id: string) => `"${chats.find((c) => c.id === id)?.title ?? 'another chat'}"`;
  const cancel = (entryId: string) =>
    run(entryId, () =>
      cancelAgentOutboxEntry(chatId, entryId).catch((err: unknown) => {
        console.warn('[chat] cancelAgentOutboxEntry failed', err);
        showToast(
          err instanceof ApiRequestError && err.status === 404
            ? 'That message was already sent'
            : 'Could not cancel the message. Try again.',
        );
      }),
    );
  return (
    <>
      <TrayHeader
        icon={<Bot size={14} color={t.text3} />}
        label={outboxHeadline(entries, titleOf)}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        toggleTestID="chat-agent-outbox-toggle"
        accessibilityLabel={expanded ? 'Hide held messages' : 'Show held messages'}
      />
      {expanded && (
        <TrayList>
          {entries.map((entry) => (
            <View key={entry.entryId}>
              <TrayDivider />
              <View className="flex-row items-center" style={{ minHeight: TRAY_ROW_HEIGHT, paddingLeft: 12 }}>
                <Text numberOfLines={2} style={{ flex: 1, color: t.text2, fontSize: 13.5 }}>
                  {entry.preview}
                </Text>
                {combined && <Text style={{ color: t.text3, fontSize: 12.5 }}>held</Text>}
                <IconAction
                  testID={`chat-agent-outbox-dismiss-${entry.entryId}`}
                  label="Don't send this message"
                  disabled={pending.has(entry.entryId)}
                  onPress={() => void cancel(entry.entryId)}
                />
              </View>
            </View>
          ))}
        </TrayList>
      )}
    </>
  );
}

/**
 * Above the composer: messages another chat's agent sent here, held until this
 * turn ends, each cancellable. Task results the daemon delivers on its own stay
 * out, as on desktop; one whose delivery stalled shows with a retry.
 */
export function AgentOutboxChip({ chatId }: { chatId: string }) {
  const entries = useChatsStore((s) => s.chats.find((c) => c.id === chatId)?.agentOutbox);
  const [local, setLocal] = useState<ReadonlySet<string>>(new Set());
  const { hidden, setHidden } = useContext(HiddenResults) ?? { hidden: local, setHidden: setLocal };
  function hide(id: string) {
    setHidden((prev) => new Set(prev).add(id));
    showToast('Result hidden', () =>
      setHidden((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      }),
    );
  }
  const messages = (entries ?? []).filter((entry) => !entry.systemOriginated);
  const stalled = (entries ?? []).filter(
    (entry) => entry.systemOriginated && entry.delivery === 'stalled' && !hidden.has(entry.entryId),
  );
  if (messages.length === 0 && stalled.length === 0) return null;

  return (
    <TrayCard testID="chat-agent-outbox">
      {stalled.length > 0 && <StalledResults chatId={chatId} entries={stalled} onHide={hide} />}
      {stalled.length > 0 && messages.length > 0 && <TrayDivider />}
      {messages.length > 0 && <HeldMessages chatId={chatId} entries={messages} />}
    </TrayCard>
  );
}
