import { Alert } from 'react-native';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { activeServer } from '../../../store/servers';

/** The sessions that already said yes, for as long as the app runs. */
const confirmed = new Set<string>();

/** Runs `change`, after asking once per session when it goes Unattended. A session without a chat yet is asked each time. */
export function guardUnattended(
  chatId: string | null,
  next: ExecutionMode,
  current: ExecutionMode,
  change: () => void,
) {
  if (next !== 'yolo' || current === 'yolo' || (chatId && confirmed.has(chatId))) return change();
  const computer = activeServer()?.label;
  const body =
    'The agent will run commands, edit files and use the network without asking you. It stops only when the turn ends or you stop it.';
  Alert.alert('Run this session unattended?', computer ? `On ${computer}\n${body}` : body, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Run unattended',
      style: 'destructive',
      onPress: () => {
        if (chatId) confirmed.add(chatId);
        change();
      },
    },
  ]);
}
