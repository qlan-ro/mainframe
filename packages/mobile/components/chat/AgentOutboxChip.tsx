import { useContext, useState, type ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { Bot, CircleAlert, X } from 'lucide-react-native';
import { FadingName } from '../ui/fading-name';
import { Text } from '../ui/text';
import { useChatName } from '../../lib/bot-names';
import { ApiRequestError, cancelAgentOutboxEntry, retryAgentOutboxEntry } from '../../lib/api';
import { showToast } from '../../store/toast';
import { useChatsStore } from '../../store/chats';
import { outboxHeadline } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';
import {
  TRAY_ICON,
  TRAY_ROW_HEIGHT,
  TRAY_TEXT_INSET,
  TrayCard,
  TrayHeader,
  useTrayTheme,
} from './activity/ComposerTray';
import { useFirstTap } from '../../hooks/useFirstTap';
import { HiddenResults } from './activity/hidden-results';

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
  onPress: ComponentProps<typeof Pressable>['onPress'];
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
        width: 40,
        height: TRAY_ROW_HEIGHT,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <X size={16} color={t.text3} />
    </Pressable>
  );
}

interface StalledRowProps {
  chatId: string;
  entry: AgentOutboxEntry;
  onHide: ComponentProps<typeof Pressable>['onPress'];
}

function StalledRow({ chatId, entry, onHide }: StalledRowProps) {
  const t = useTrayTheme();
  const { pending, run } = usePendingSet();
  const retry = () =>
    run(entry.entryId, () =>
      retryAgentOutboxEntry(chatId, entry.entryId).catch((err: unknown) => {
        console.warn('[chat] retryAgentOutboxEntry failed', err);
        showToast(
          err instanceof ApiRequestError && err.status === 409
            ? 'The sub-agent’s result is still queued'
            : 'Couldn’t deliver the sub-agent’s result',
        );
      }),
    );
  return (
    <View
      className="flex-row items-center"
      style={{ minHeight: TRAY_ROW_HEIGHT, paddingLeft: TRAY_TEXT_INSET, gap: 4 }}
    >
      <FadingName fill surface="card" style={{ color: t.text, fontSize: 15 }}>
        {entry.preview}
      </FadingName>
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
        <Text style={{ color: t.text2, fontSize: 15, fontWeight: '500' }}>Retry</Text>
      </Pressable>
      <IconAction
        testID={`chat-agent-outbox-hide-${entry.entryId}`}
        label={`Hide the notice for ${entry.preview}`}
        onPress={onHide}
      />
    </View>
  );
}

/** Stalled results fold under an amber summary, open at first when there is one. */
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
  const firstTap = useFirstTap();
  const single = entries.length === 1;
  const expanded = choice ?? single;
  const summary = single ? 'Sub-agent’s result not delivered' : `${entries.length} sub-agent results not delivered`;
  return (
    <>
      <TrayHeader
        icon={<CircleAlert size={TRAY_ICON} color={t.amber} />}
        label={summary}
        labelColor={t.amber}
        expanded={expanded}
        onToggle={() => setChoice(!expanded)}
        toggleTestID="chat-agent-outbox-stalled-toggle"
        accessibilityLabel={`${expanded ? 'Hide' : 'Show'} ${single ? 'undelivered sub-agent result' : `${entries.length} undelivered sub-agent results`}`}
      />
      {expanded &&
        entries.map((entry) => (
          <StalledRow
            key={entry.entryId}
            chatId={chatId}
            entry={entry}
            onHide={firstTap(() => onHide(entry.entryId))}
          />
        ))}
    </>
  );
}

function HeldMessages({ chatId, entries }: { chatId: string; entries: AgentOutboxEntry[] }) {
  const t = useTrayTheme();
  const chats = useChatsStore((s) => s.chats);
  const [expanded, setExpanded] = useState(false);
  const { pending, run } = usePendingSet();
  const firstTap = useFirstTap();
  const nameOf = useChatName();
  const titleOf = (id: string) => {
    const chat = chats.find((c) => c.id === id);
    return `"${(chat && nameOf(chat)) ?? 'another session'}"`;
  };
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
        icon={<Bot size={TRAY_ICON} color={t.text3} />}
        label={outboxHeadline(entries, titleOf)}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        toggleTestID="chat-agent-outbox-toggle"
        accessibilityLabel={expanded ? 'Hide held messages' : 'Show held messages'}
      />
      {expanded &&
        entries.map((entry) => (
          <View
            key={entry.entryId}
            className="flex-row items-center"
            style={{ minHeight: TRAY_ROW_HEIGHT, paddingLeft: TRAY_TEXT_INSET }}
          >
            <Text numberOfLines={2} style={{ flex: 1, color: t.text, fontSize: 15 }}>
              {entry.preview}
            </Text>
            <IconAction
              testID={`chat-agent-outbox-dismiss-${entry.entryId}`}
              label="Don't send this message"
              disabled={pending.has(entry.entryId)}
              onPress={firstTap(() => void cancel(entry.entryId))}
            />
          </View>
        ))}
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
      {messages.length > 0 && <HeldMessages chatId={chatId} entries={messages} />}
    </TrayCard>
  );
}
