import { FadingName } from '../../ui/fading-name';
import { useContext, useState, type ComponentType } from 'react';
import { Pressable, View } from 'react-native';
import { CircleAlert, Clock, Copy, Pause, Pencil, X } from 'lucide-react-native';
import { Text } from '../../ui/text';
import {
  ActivityOpen,
  TRAY_ROW_HEIGHT,
  TrayList,
  TrayCard,
  TrayDivider,
  TrayHeader,
  useTrayTheme,
} from '../activity/ComposerTray';
import { HeldSend, heldSummary, type HeldRow } from './HeldSend';
import { QueueHeadAction, QueueLine, SEND_NOW_DETAIL, queueCount, type QueueRow } from './QueueHeadAction';

export { SEND_NOW_DETAIL, type QueueRow };
/** A queued row, or one this window holds after a Stop or a lost reply. */
export type TrayRow = QueueRow | (HeldRow & { held: true });

/** Why Edit is off: entering an edit would set the draft that is going out aside, and bring it back later. */
export const EDIT_LOCKED_NOTE = 'Edit returns once your message is sent.';

interface QueueTrayProps {
  chatId: string;
  rows: QueueRow[];
  heldRows?: HeldRow[];
  editingId: string | null;
  /** An ordinary send is out: Edit would take the composer from under it. */
  editLocked?: boolean;
  /** Absent in a chat that takes no message: its rows can only be copied or removed. */
  onEdit?: (row: TrayRow) => void;
  onCopy: (row: TrayRow) => void;
  onRemove: (row: TrayRow) => void;
  /** The held rows shown when the user pressed Send: the page sends exactly these, or none. */
  onSendHeld?: (rows: HeldRow[]) => void;
}

const preview = (row: TrayRow) => row.content.trim().split('\n')[0] || 'Image attachment';
const heldLabel = (row: TrayRow) => (!('held' in row) ? null : row.unconfirmed ? 'May have been sent' : 'Not sent');

export function QueueTray({ chatId, rows: queued, heldRows = [], editingId, editLocked, ...actions }: QueueTrayProps) {
  const { onEdit, onCopy, onRemove, onSendHeld } = actions;
  const t = useTrayTheme();
  const [local, setExpanded] = useState(false);
  const combined = useContext(ActivityOpen);
  const expanded = combined ?? local;
  const [openId, setOpenId] = useState<string | null>(null);
  const rows: TrayRow[] = [...heldRows.map((row) => ({ ...row, held: true as const })), ...queued];
  const head = rows[0];
  if (!head) return null;
  const holding = heldRows.length > 0;
  const count = holding ? heldSummary(heldRows) : lostContext(head) ? 'Not sent' : queueCount(queued);
  const icon = holding ? (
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
    <TrayCard testID="chat-queue-tray" shrinking>
      <View className="flex-row items-center">
        <View style={{ flex: 1, minWidth: 0 }}>
          {combined === undefined && (
            <TrayHeader
              icon={icon}
              label={expanded ? count : `${count} · ${preview(head)}`}
              expanded={expanded}
              onToggle={() => {
                setOpenId(null);
                setExpanded(!expanded);
              }}
              toggleTestID="chat-queue-toggle"
              accessibilityLabel={expanded ? 'Hide queued messages' : 'Show queued messages'}
            />
          )}
        </View>
        {holding && onSendHeld && <HeldSend rows={heldRows} onSend={onSendHeld} />}
        {!combined && !holding && onEdit && queued[0] && <QueueHeadAction chatId={chatId} head={queued[0]} />}
      </View>
      {!combined && holding && <QueueLine chatId={chatId} rows={queued} />}
      {expanded && (
        <TrayList testID="chat-queue-list">
          {editLocked && (
            <Text style={{ color: t.text3, fontSize: 12.5, paddingHorizontal: 12, paddingBottom: 8 }}>
              {EDIT_LOCKED_NOTE}
            </Text>
          )}
          {rows.map((row, index) => (
            <View key={row.messageId}>
              <TrayDivider />
              <QueuedMessage
                row={row}
                index={index}
                open={row.messageId === openId}
                onToggle={() => setOpenId(openId === row.messageId ? null : row.messageId)}
                queueHead={row === queued[0]}
                editing={row.messageId === editingId}
                editLocked={editLocked === true}
                onEdit={onEdit && fold(onEdit)}
                onCopy={fold(onCopy)}
                onRemove={onRemove}
              />
            </View>
          ))}
        </TrayList>
      )}
    </TrayCard>
  );
}

interface QueuedMessageProps {
  row: TrayRow;
  index: number;
  open: boolean;
  onToggle: () => void;
  queueHead: boolean;
  editing: boolean;
  editLocked: boolean;
  onEdit?: (row: TrayRow) => void;
  onCopy: (row: TrayRow) => void;
  onRemove: (row: TrayRow) => void;
}

function lostContext(row: TrayRow) {
  return 'delivery' in row && row.delivery === 'context-lost';
}

function QueuedMessage(props: QueuedMessageProps) {
  const { row, index, open, onToggle, queueHead, editing } = props;
  const t = useTrayTheme();
  const failed = heldLabel(row) ?? (lostContext(row) ? 'Not sent' : null);
  const combined = useContext(ActivityOpen);
  const paused = queueHead && 'pauseReason' in row && row.pauseReason;
  const state = failed ?? (editing ? 'Editing' : paused ? 'Paused' : null);
  const status = state ?? (combined ? 'queued' : null);
  const images = row.attachmentIds?.length ?? 0;
  const style = { color: t.text, fontSize: 14, lineHeight: 19 };
  const summary = row.content.trim() ? preview(row) : images > 1 ? `${images} images` : 'Image attachment';
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[`Queued message ${index + 1}`, state, open ? row.content.trim() || summary : summary]
          .filter(Boolean)
          .join(', ')}
        onPress={onToggle}
        className="flex-row items-start"
        style={{ minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12, paddingVertical: 12, gap: 8 }}
      >
        {!combined && <Text style={{ color: t.text3, fontSize: 13 }}>{index + 1}</Text>}
        {open ? (
          <Text style={[style, { flex: 1 }]}>{row.content.trim() ? row.content : summary}</Text>
        ) : (
          <FadingName fill surface="raised" style={style}>
            {summary}
          </FadingName>
        )}
        {status && <Text style={{ color: failed ? t.red : t.text3, fontSize: 12.5 }}>{status}</Text>}
      </Pressable>
      {open && <MessageDetails {...props} />}
    </>
  );
}

function MessageDetails({ row, index, queueHead, editLocked, onEdit, onCopy, onRemove }: QueuedMessageProps) {
  const t = useTrayTheme();
  const images = row.attachmentIds?.length ?? 0;
  const n = index + 1;

  const pause = queueHead && 'pauseReason' in row && row.pauseReason ? row : null;
  const notes = [
    lostContext(row)
      ? {
          text: 'The worker restarted and lost the private instructions. Copy the message, then remove the queued original before sending.',
          color: t.amber,
        }
      : null,

    pause ? { text: `Paused · ${pause.pauseReason}`, color: t.text3 } : null,
    pause?.heldByWork ? { text: SEND_NOW_DETAIL, color: t.text3 } : null,
  ].filter((note) => note !== null);
  return (
    <View style={{ paddingLeft: 12, paddingRight: 4 }}>
      <View style={{ paddingRight: 8, gap: 2 }}>
        {images > 0 && !!row.content.trim() && (
          <Text style={{ color: t.text3, fontSize: 12.5 }}>{images === 1 ? '1 image' : `${images} images`}</Text>
        )}
        {notes.map((note) => (
          <Text key={note.text} style={{ color: note.color, fontSize: 12.5 }}>
            {note.text}
          </Text>
        ))}
      </View>
      <View className="flex-row justify-end">
        {onEdit && !lostContext(row) && (
          <RowAction
            icon={Pencil}
            label="Edit"
            name={`Edit queued message ${n}`}
            disabled={editLocked}
            onPress={() => onEdit(row)}
          />
        )}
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
  disabled,
  onPress,
}: {
  icon: ComponentType<{ size?: number; color?: string }>;
  label: string;
  name: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTrayTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center"
      style={{
        minHeight: TRAY_ROW_HEIGHT,
        minWidth: TRAY_ROW_HEIGHT,
        paddingHorizontal: 10,
        gap: 5,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Icon size={14} color={t.text2} />
      <Text style={{ color: t.text2, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}
