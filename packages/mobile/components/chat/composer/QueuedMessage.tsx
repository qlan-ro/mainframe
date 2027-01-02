import { useState, type ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../../ui/text';
import { TRAY_END, TRAY_TEXT_INSET, useTrayTheme } from '../activity/ComposerTray';
import type { useFirstTap } from '../../../hooks/useFirstTap';
import type { HeldRow } from './HeldSend';
import { SEND_NOW_DETAIL, type QueueRow } from './QueueHeadAction';

/** A queued row, or one this window holds after a Stop or a lost reply. */
export type TrayRow = QueueRow | (HeldRow & { held: true });

export const preview = (row: TrayRow) => row.content.trim().split('\n')[0] || 'Image attachment';

const DELIVERIES: Partial<Record<string, { state: string; note: string }>> = {
  'context-lost': {
    state: 'Not sent',
    note: 'The worker restarted and lost the private instructions. Copy the message, then remove the queued original before sending.',
  },
  rejected: { state: 'Not sent', note: 'The message was not sent. The queue is paused.' },
  unconfirmed: { state: 'May have been sent', note: 'Not confirmed by the agent. It may have been received.' },
};
/** What went wrong with a message the worker holds. The ones behind it wait. */
export const trouble = (row: TrayRow) => ('delivery' in row && row.delivery ? DELIVERIES[row.delivery] : undefined);
const lostContext = (row: TrayRow) => 'delivery' in row && row.delivery === 'context-lost';
const heldLabel = (row: TrayRow) => (!('held' in row) ? null : row.unconfirmed ? 'May have been sent' : 'Not sent');
const imagesOf = (row: TrayRow) => row.attachmentIds?.length ?? 0;
const imageCount = (images: number) => (images === 1 ? '1 image' : `${images} images`);

interface QueuedMessageProps {
  row: TrayRow;
  index: number;
  queueHead: boolean;
  /** The tray's title tells the state of this row. */
  titled: boolean;
  /** The first queued message needs the person, so this one waits. */
  blocked?: boolean;
  editing: boolean;
  editLocked: boolean;
  onEdit?: (row: TrayRow) => void;
  onCopy: (row: TrayRow) => void;
  onRemove: (row: TrayRow) => void;
  /** The list's: the next message moves up when one is removed. */
  firstTap: ReturnType<typeof useFirstTap>;
}

/** Two lines of a waiting message, all of them after a tap, with what can be done to it in words below. */
export function QueuedMessage(props: QueuedMessageProps) {
  const { row, index, queueHead, titled, blocked, editing } = props;
  const t = useTrayTheme();
  const [whole, setWhole] = useState(false);
  const failed = heldLabel(row) ?? trouble(row)?.state ?? null;
  const paused = queueHead && 'pauseReason' in row && row.pauseReason;
  const state = failed ?? (editing ? 'Editing' : paused ? 'Paused' : null);
  const images = imagesOf(row);
  const text = row.content.trim() || (images > 1 ? imageCount(images) : 'Image attachment');
  return (
    <View style={{ paddingLeft: TRAY_TEXT_INSET, paddingRight: TRAY_END, paddingBottom: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: whole }}
        accessibilityLabel={[`Queued message ${index + 1}`, state, text].filter(Boolean).join(', ')}
        onPress={() => setWhole(!whole)}
        className="pt-1"
      >
        <Text numberOfLines={whole ? undefined : 2} className="text-mv-15 text-mv-text">
          {text}
        </Text>
      </Pressable>
      <Notes row={row} queueHead={queueHead} blocked={blocked} writable={props.onEdit !== undefined} />
      <View className="flex-row items-center gap-5">
        <RowActions {...props} />
        <View className="flex-1" />
        {state && !(titled && trouble(row)) && (
          <Text style={{ color: failed ? t.red : t.text3, fontSize: 14 }}>{state}</Text>
        )}
        {images > 0 && row.content.trim() !== '' && (
          <Text className="text-mv-14 text-mv-text-3">{imageCount(images)}</Text>
        )}
      </View>
    </View>
  );
}

type NotesProps = Pick<QueuedMessageProps, 'row' | 'queueHead' | 'blocked'> & { writable: boolean };

function Notes({ row, queueHead, blocked, writable }: NotesProps) {
  const t = useTrayTheme();
  const failed = trouble(row);
  const unsendable = writable && 'delivery' in row && row.delivery === 'rejected' && !row.content.trim();
  const pause = queueHead && 'pauseReason' in row && row.pauseReason ? row : null;
  const notes = [
    failed && { text: failed.note, color: t.amber },
    unsendable && { text: 'Copy it to the message box, then remove this one.', color: t.amber },
    !failed && blocked && { text: 'Waiting on the message above', color: t.text3 },
    pause && { text: `Paused · ${pause.pauseReason}`, color: t.text3 },
    pause?.heldByWork && { text: SEND_NOW_DETAIL, color: t.text3 },
  ].filter((note) => !!note);
  return notes.map((note) => (
    <Text key={note.text} style={{ color: note.color, fontSize: 13, marginTop: 2 }}>
      {note.text}
    </Text>
  ));
}

function RowActions({ row, index, editLocked, onEdit, onCopy, onRemove, firstTap }: QueuedMessageProps) {
  const n = index + 1;
  return (
    <>
      {onEdit && !lostContext(row) && (
        <RowAction label="Edit" name={`Edit queued message ${n}`} disabled={editLocked} onPress={() => onEdit(row)} />
      )}
      <RowAction label="Copy" name={`Copy queued message ${n} to composer`} onPress={() => onCopy(row)} />
      <RowAction label="Remove" name={`Remove queued message ${n}`} onPress={firstTap(() => onRemove(row))} />
    </>
  );
}

interface RowActionProps {
  label: string;
  name: string;
  disabled?: boolean;
  onPress: ComponentProps<typeof Pressable>['onPress'];
}

function RowAction({ label, name, disabled, onPress }: RowActionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 8, left: 10, right: 10 }}
      className="min-h-[30px] justify-center"
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <Text className="text-mv-14 text-mv-text-3">{label}</Text>
    </Pressable>
  );
}
