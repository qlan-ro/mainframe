import { useState, type ComponentType } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { CircleAlert, Clock, Copy, Pause, Pencil, X } from 'lucide-react-native';
import type { embedHeldRows, embedQueueRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { resumeQueuedMessages, sendHeldQueueNow } from '../../../lib/api';
import { Text } from '../../ui/text';
import { TRAY_ROW_HEIGHT, TrayCard, TrayDivider, TrayHeader, useTrayTheme } from '../activity/ComposerTray';

export type QueueRow = ReturnType<typeof embedQueueRows.parse>[number];
type HeldRow = ReturnType<typeof embedHeldRows.parse>[number];
/** A queued row, or one this window holds after a Stop or a lost reply. */
export type TrayRow = QueueRow | (HeldRow & { held: true });

/** Why Send now on a row held by background work is not an ordinary send. */
export const SEND_NOW_DETAIL = 'Send now may add it to the work still running.';

interface QueueTrayProps {
  chatId: string;
  rows: QueueRow[];
  heldRows?: HeldRow[];
  editingId: string | null;
  onEdit: (row: TrayRow) => void;
  onCopy: (row: TrayRow) => void;
  onRemove: (row: TrayRow) => void;
  onSendHeld?: (row: TrayRow) => void;
}

const preview = (row: TrayRow) => row.content.trim().split('\n')[0] || 'Image attachment';
const heldLabel = (row: TrayRow) => (!('held' in row) ? null : row.unconfirmed ? 'May have been sent' : 'Not sent');

/**
 * Above the composer: messages waiting for the turn to end, folded to one line.
 * What a Stop or a lost reply gave back comes first, with its Send on that line,
 * as does the paused queue head's Send now or Resume; opening the tray shows
 * every message in full with Edit, Copy and Remove.
 */
export function QueueTray({ chatId, rows: queued, heldRows = [], editingId, ...actions }: QueueTrayProps) {
  const { onEdit, onCopy, onRemove, onSendHeld } = actions;
  const t = useTrayTheme();
  const [expanded, setExpanded] = useState(false);
  const rows: TrayRow[] = [...heldRows.map((row) => ({ ...row, held: true as const })), ...queued];
  const head = rows[0];
  if (!head) return null;
  const held = heldLabel(head);
  const more = rows.length > 1 ? ` +${rows.length - 1}` : '';
  const count = held ? `${held}${more}` : rows.length === 1 ? 'Queued' : `${rows.length} queued`;
  const icon = held ? (
    <CircleAlert size={14} color={t.amber} />
  ) : 'pauseReason' in head && head.pauseReason ? (
    <Pause size={14} color={t.amber} />
  ) : (
    <Clock size={14} color={t.text3} />
  );
  const fold = (action: (row: TrayRow) => void) => (row: TrayRow) => {
    setExpanded(false);
    action(row);
  };

  return (
    <TrayCard testID="chat-queue-tray">
      <View className="flex-row items-center">
        <View style={{ flex: 1, minWidth: 0 }}>
          <TrayHeader
            icon={icon}
            label={`${count} · ${preview(head)}`}
            expanded={expanded}
            onToggle={() => setExpanded((value) => !value)}
            toggleTestID="chat-queue-toggle"
            accessibilityLabel={expanded ? 'Hide queued messages' : 'Show queued messages'}
          />
        </View>
        {held && onSendHeld && <HeldAction head={head} onSend={onSendHeld} />}
        {queued[0] && <HeadAction chatId={chatId} head={queued[0]} />}
      </View>
      {expanded && (
        <ScrollView style={{ maxHeight: TRAY_ROW_HEIGHT * 4 }} keyboardShouldPersistTaps="handled">
          {rows.map((row, index) => (
            <View key={row.messageId}>
              <TrayDivider />
              <QueuedMessage
                row={row}
                index={index}
                queueHead={row === queued[0]}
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

function HeldAction({ head, onSend }: { head: TrayRow; onSend: (row: TrayRow) => void }) {
  const t = useTrayTheme();
  const unconfirmed = 'held' in head && head.unconfirmed === true;
  return (
    <Pressable
      testID="queue-send-held"
      accessibilityRole="button"
      accessibilityLabel={unconfirmed ? 'Send the held messages again' : 'Send the messages that were not sent'}
      onPress={() => onSend(head)}
      style={{ minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12, justifyContent: 'center' }}
    >
      <Text style={{ color: t.accent, fontSize: 13, fontWeight: '600' }}>Send</Text>
    </Pressable>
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
  row: TrayRow;
  index: number;
  queueHead: boolean;
  editing: boolean;
  onEdit: (row: TrayRow) => void;
  onCopy: (row: TrayRow) => void;
  onRemove: (row: TrayRow) => void;
}

function QueuedMessage({ row, index, queueHead, editing, onEdit, onCopy, onRemove }: QueuedMessageProps) {
  const t = useTrayTheme();
  const images = row.attachmentIds?.length ?? 0;
  const n = index + 1;
  const held = heldLabel(row);
  const pause = queueHead && 'pauseReason' in row && row.pauseReason ? row : null;
  const notes = [
    held ? { text: held, color: t.amber } : null,
    editing ? { text: 'Editing in the composer', color: t.amber } : null,
    pause ? { text: `Paused · ${pause.pauseReason}`, color: t.text3 } : null,
    pause?.heldByWork ? { text: SEND_NOW_DETAIL, color: t.text3 } : null,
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
