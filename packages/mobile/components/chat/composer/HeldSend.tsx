import { Alert, Pressable } from 'react-native';
import type { embedHeldRows } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { Text } from '../../ui/text';
import { TRAY_ROW_HEIGHT, useTrayTheme } from '../activity/ComposerTray';

export type HeldRow = ReturnType<typeof embedHeldRows.parse>[number];

const counts = (rows: HeldRow[]) => {
  const unsure = rows.filter((row) => row.unconfirmed === true).length;
  return { unsure, unsent: rows.length - unsure, total: rows.length };
};

/** The whole held batch's state: Send goes out from its first row, so it covers every row. */
export function heldSummary(rows: HeldRow[]): string {
  const { unsure, unsent, total } = counts(rows);
  if (total === 1) return unsure ? 'May have been sent' : 'Not sent';
  const parts = [unsent ? `${unsent} not sent` : '', unsure ? `${unsure} may have been sent` : ''];
  return parts.filter(Boolean).join(', ');
}

function confirmCopy(rows: HeldRow[]) {
  const { unsure, unsent, total } = counts(rows);
  if (total === 1) return { title: 'Send this message again?', body: 'It may already have reached the agent.' };
  const sure = unsent ? ` ${unsent} ${unsent === 1 ? 'was' : 'were'} not sent.` : '';
  return {
    title: `Send all ${total} held messages again?`,
    body: `${unsure === total ? 'All' : unsure} of them may already have reached the agent.${sure}`,
  };
}

/**
 * Sends the held batch, bound to the rows on screen at the press. When any row of it may already have
 * gone out, a native alert names the count and asks before resending; Cancel sends nothing.
 */
export function HeldSend({ rows, onSend }: { rows: HeldRow[]; onSend: (rows: HeldRow[]) => void }) {
  const t = useTrayTheme();
  const { unsure, total } = counts(rows);
  const name =
    total === 1
      ? unsure
        ? 'Send the held message again'
        : 'Send the message that was not sent'
      : `Send all ${total} held messages${unsure ? `, ${unsure} may have been sent` : ''}`;
  const press = () => {
    if (!unsure) return onSend(rows);
    const { title, body } = confirmCopy(rows);
    Alert.alert(title, `${body} Sending again may deliver ${unsure === 1 ? 'it' : 'them'} twice.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: total === 1 ? 'Send again' : `Send all ${total}`, onPress: () => onSend(rows) },
    ]);
  };
  return (
    <Pressable
      testID="queue-send-held"
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={press}
      style={{ minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 8, justifyContent: 'center' }}
    >
      <Text style={{ color: t.accentInk, fontSize: 15, fontWeight: '600' }}>
        {total === 1 ? 'Send' : `Send ${total}`}
      </Text>
    </Pressable>
  );
}
