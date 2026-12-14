import { useState, type ComponentType } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { Clock, Copy, Pause, Pencil, X } from 'lucide-react-native';
import type { embedQueueRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { resumeQueuedMessages, sendHeldQueueNow } from '../../../lib/api';
import { Text } from '../../ui/text';
import { TRAY_ROW_HEIGHT, TrayCard, TrayDivider, TrayHeader, useTrayTheme } from '../activity/ComposerTray';

export type QueueRow = ReturnType<typeof embedQueueRows.parse>[number];

/** Why Send now on a row held by background work is not an ordinary send. */
export const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

interface QueueTrayProps {
  chatId: string;
  rows: QueueRow[];
  editingId: string | null;
  onEdit: (row: QueueRow) => void;
  onCopy: (row: QueueRow) => void;
  onRemove: (row: QueueRow) => void;
}

const preview = (row: QueueRow) => row.content.trim().split('\n')[0] || 'Image attachment';

/**
 * Above the composer: messages waiting for the turn to end, folded to one line.
 * The paused head's Send now or Resume stays on that line; opening the tray shows
 * every message in full with Edit, Copy and Remove.
 */
export function QueueTray({ chatId, rows, editingId, onEdit, onCopy, onRemove }: QueueTrayProps) {
  const t = useTrayTheme();
  const [expanded, setExpanded] = useState(false);
  const head = rows[0];
  if (!head) return null;
  const count = rows.length === 1 ? 'Queued' : `${rows.length} queued`;
  const fold = (action: (row: QueueRow) => void) => (row: QueueRow) => {
    setExpanded(false);
    action(row);
  };

  return (
    <TrayCard testID="chat-queue-tray">
      <View className="flex-row items-center">
        <View style={{ flex: 1, minWidth: 0 }}>
          <TrayHeader
            icon={head.pauseReason ? <Pause size={14} color={t.amber} /> : <Clock size={14} color={t.text3} />}
            label={`${count} · ${preview(head)}`}
            expanded={expanded}
            onToggle={() => setExpanded((value) => !value)}
            toggleTestID="chat-queue-toggle"
            accessibilityLabel={expanded ? 'Hide queued messages' : 'Show queued messages'}
          />
        </View>
        <HeadAction chatId={chatId} head={head} />
      </View>
      {expanded && (
        <ScrollView style={{ maxHeight: TRAY_ROW_HEIGHT * 4 }} keyboardShouldPersistTaps="handled">
          {rows.map((row, index) => (
            <View key={row.messageId}>
              <TrayDivider />
              <QueuedMessage
                row={row}
                index={index}
                editing={row.messageId === editingId}
                onEdit={fold(onEdit)}
                onCopy={fold(onCopy)}
                onRemove={onRemove}
              />
            </View>
          ))}
        </ScrollView>
      )}
    </TrayCard>
  );
}

function HeadAction({ chatId, head }: { chatId: string; head: QueueRow }) {
  const t = useTrayTheme();
  const [pending, setPending] = useState(false);
  if (!head.pauseReason) return null;
  const sendNow = head.heldByWork === true;
  const run = () => {
    setPending(true);
    const request = sendNow ? sendHeldQueueNow(chatId, head.messageId) : resumeQueuedMessages(chatId);
    void request
      .catch(() => Alert.alert(sendNow ? 'Could not send the queued message' : 'Could not resume the queue'))
      .finally(() => setPending(false));
  };
  return (
    <Pressable
      testID={sendNow ? 'queue-send-now' : 'queue-resume'}
      accessibilityRole="button"
      accessibilityHint={sendNow ? SEND_NOW_DETAIL : 'Sends the queue once the agent is idle.'}
      disabled={pending}
      onPress={run}
      style={{
        minHeight: TRAY_ROW_HEIGHT,
        paddingHorizontal: 12,
        justifyContent: 'center',
        opacity: pending ? 0.4 : 1,
      }}
    >
      <Text style={{ color: t.accent, fontSize: 13, fontWeight: '600' }}>{sendNow ? 'Send now' : 'Resume'}</Text>
    </Pressable>
  );
}

interface QueuedMessageProps {
  row: QueueRow;
  index: number;
  editing: boolean;
  onEdit: (row: QueueRow) => void;
  onCopy: (row: QueueRow) => void;
  onRemove: (row: QueueRow) => void;
}

function QueuedMessage({ row, index, editing, onEdit, onCopy, onRemove }: QueuedMessageProps) {
  const t = useTrayTheme();
  const images = row.attachmentIds?.length ?? 0;
  const n = index + 1;
  const notes = [
    editing ? { text: 'Editing in the composer', color: t.amber } : null,
    row.pauseReason && index === 0 ? { text: `Paused · ${row.pauseReason}`, color: t.text3 } : null,
    row.heldByWork && row.pauseReason && index === 0 ? { text: SEND_NOW_DETAIL, color: t.text3 } : null,
  ].filter((note) => note !== null);
  return (
    <View style={{ paddingLeft: 12, paddingRight: 4, paddingTop: 10 }}>
      <View style={{ paddingRight: 8, gap: 2 }}>
        {row.content.trim() ? (
          <Text selectable style={{ color: t.text, fontSize: 14, lineHeight: 19 }}>
            {row.content}
          </Text>
        ) : null}
        {images > 0 && (
          <Text style={{ color: t.text3, fontSize: 12.5 }}>{images === 1 ? '1 image' : `${images} images`}</Text>
        )}
        {notes.map((note) => (
          <Text key={note.text} style={{ color: note.color, fontSize: 12.5 }}>
            {note.text}
          </Text>
        ))}
      </View>
      <View className="flex-row justify-end">
        <RowAction icon={Pencil} label="Edit" name={`Edit queued message ${n}`} onPress={() => onEdit(row)} />
        <RowAction icon={Copy} label="Copy" name={`Copy queued message ${n} to composer`} onPress={() => onCopy(row)} />
        <RowAction icon={X} label="Remove" name={`Remove queued message ${n}`} onPress={() => onRemove(row)} />
      </View>
    </View>
  );
}

function RowAction({
  icon: Icon,
  label,
  name,
  onPress,
}: {
  icon: ComponentType<{ size?: number; color?: string }>;
  label: string;
  name: string;
  onPress: () => void;
}) {
  const t = useTrayTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      className="flex-row items-center"
      style={{ minHeight: TRAY_ROW_HEIGHT, minWidth: TRAY_ROW_HEIGHT, paddingHorizontal: 10, gap: 5 }}
    >
      <Icon size={14} color={t.text2} />
      <Text style={{ color: t.text2, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}
