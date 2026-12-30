/** Tells the worker what was read on this phone, so it is read on every device. */
import { AppState } from 'react-native';
import { useChatsStore } from '../store/chats';
import { isNew, onReadMarksLoaded, readMarks, rememberRead } from '../store/read-marks';
import { activeServer } from '../store/servers';
import { markChatRead } from './api';
import { daemonClient } from './daemon-client';

const sending = new Set<string>();

async function tellWorker(chatId: string, unreadAt: string): Promise<void> {
  const read = `${activeServer()?.id} ${chatId} ${unreadAt}`;
  if (sending.has(read)) return;
  sending.add(read);
  try {
    await markChatRead(chatId, unreadAt);
  } catch (error) {
    console.warn('[read-state] could not mark a session read', { chatId, error });
  }
  sending.delete(read);
}

/** The open chat is read while the app is in front; the rest was read here before. */
function settle(): void {
  if (!daemonClient.connected) return;
  const { chats, focusedChatId } = useChatsStore.getState();
  const marks = readMarks(activeServer());
  for (const { id, unreadAt, askedByChatId } of chats) {
    if (!unreadAt) continue;
    const fresh = isNew(marks, id, unreadAt);
    const seen = id === focusedChatId || (!!askedByChatId && askedByChatId === focusedChatId);
    if (fresh && (!seen || AppState.currentState !== 'active')) continue;
    if (fresh) rememberRead(id, unreadAt);
    void tellWorker(id, unreadAt);
  }
}

export function keepReadState(): () => void {
  const stops = [useChatsStore.subscribe(settle), onReadMarksLoaded(settle), daemonClient.onConnectionChange(settle)];
  const app = AppState.addEventListener('change', settle);
  return () => {
    stops.forEach((stop) => stop());
    app.remove();
  };
}
