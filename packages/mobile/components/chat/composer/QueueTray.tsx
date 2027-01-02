import { useState } from 'react';
import { View } from 'react-native';
import { CircleAlert, Clock, Pause } from 'lucide-react-native';
import { Text } from '../../ui/text';
import {
  TRAY_ICON,
  TRAY_INSET,
  TRAY_ROW_HEIGHT,
  TRAY_TEXT_INSET,
  TrayCard,
  TrayHeader,
  useTrayTheme,
} from '../activity/ComposerTray';
import { useFirstTap } from '../../../hooks/useFirstTap';
import { HeldSend, heldSummary, type HeldRow } from './HeldSend';
import { QueueHeadAction, SEND_NOW_DETAIL, queueCount, type QueueRow } from './QueueHeadAction';
import { QueuedMessage, preview, trouble, type TrayRow } from './QueuedMessage';

export { SEND_NOW_DETAIL, type QueueRow, type TrayRow };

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

/** Under a held batch, the daemon's queue keeps its own count, state and action. */
function QueueLine({ chatId, rows, writable }: { chatId: string; rows: QueueRow[]; writable: boolean }) {
  const t = useTrayTheme();
  const head = rows[0];
  if (!head) return null;
  const failed = trouble(head)?.state;
  const Icon = failed ? CircleAlert : head.pauseReason ? Pause : Clock;
  const label = failed ?? `${queueCount(rows)}${head.pauseReason ? ' · Paused' : ''}`;
  return (
    <View testID="chat-queue-line" className="flex-row items-center" style={{ minHeight: TRAY_ROW_HEIGHT }}>
      <View className="min-w-0 flex-1 flex-row items-center gap-2" style={{ paddingLeft: TRAY_INSET }}>
        <Icon size={TRAY_ICON} color={failed || head.pauseReason ? t.amber : t.text3} />
        <Text style={{ flex: 1, color: t.text2, fontSize: 15, fontWeight: '600' }}>{label}</Text>
      </View>
      {writable && <QueueHeadAction chatId={chatId} head={head} />}
    </View>
  );
}

export function QueueTray({ chatId, rows: queued, heldRows = [], editingId, editLocked, ...actions }: QueueTrayProps) {
  const { onEdit, onCopy, onRemove, onSendHeld } = actions;
  const t = useTrayTheme();
  const [expanded, setExpanded] = useState(false);
  const firstTap = useFirstTap();
  const rows: TrayRow[] = [...heldRows.map((row) => ({ ...row, held: true as const })), ...queued];
  const head = rows[0];
  if (!head) return null;
  const holding = heldRows.length > 0;
  const count = holding ? heldSummary(heldRows) : (trouble(head)?.state ?? queueCount(queued));
  const stuck = queued[0] && trouble(queued[0]) !== undefined;
  const icon =
    holding || stuck ? (
      <CircleAlert size={TRAY_ICON} color={t.amber} />
    ) : 'pauseReason' in head && head.pauseReason ? (
      <Pause size={TRAY_ICON} color={t.amber} />
    ) : (
      <Clock size={TRAY_ICON} color={t.text3} />
    );
  const fold = (action: (row: TrayRow) => void) => (row: TrayRow) => {
    setExpanded(false);
    action(row);
  };

  return (
    <TrayCard testID="chat-queue-tray">
      <TrayHeader
        icon={icon}
        label={expanded ? count : `${count} · ${preview(head)}`}
        action={
          holding
            ? onSendHeld && <HeldSend rows={heldRows} onSend={onSendHeld} />
            : onEdit && queued[0] && <QueueHeadAction chatId={chatId} head={queued[0]} />
        }
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        toggleTestID="chat-queue-toggle"
        accessibilityLabel={expanded ? 'Hide queued messages' : 'Show queued messages'}
      />
      {holding && <QueueLine chatId={chatId} rows={queued} writable={onEdit !== undefined} />}
      {expanded && (
        <View testID="chat-queue-list">
          {editLocked && (
            <Text className="pb-2 pr-3 text-mv-13 text-mv-text-3" style={{ paddingLeft: TRAY_TEXT_INSET }}>
              {EDIT_LOCKED_NOTE}
            </Text>
          )}
          {rows.map((row, index) => (
            <QueuedMessage
              key={row.messageId}
              row={row}
              index={index}
              queueHead={row === queued[0]}
              titled={row === head}
              blocked={stuck && !('held' in row)}
              editing={row.messageId === editingId}
              editLocked={editLocked === true}
              onEdit={onEdit && fold(onEdit)}
              onCopy={fold(onCopy)}
              onRemove={onRemove}
              firstTap={firstTap}
            />
          ))}
        </View>
      )}
    </TrayCard>
  );
}
