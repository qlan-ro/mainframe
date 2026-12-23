import { create } from 'zustand';
import { ReplyReader } from '@qlan-ro/mainframe-client-core/voice/speakable';
import { showToast } from '../../store/toast';
import { speech } from './voice-platform';

interface ReadAloud {
  /** The chat whose reply is being read. */
  readonly chatId: string | null;
}

export const useReadAloud = create<ReadAloud>(() => ({ chatId: null }));

let turn = 0;

export function stopReading(): void {
  turn++;
  if (useReadAloud.getState().chatId === null) return;
  useReadAloud.setState({ chatId: null });
  speech.stop();
}

/** Reads one reply word for word in the phone's own voice. It needs no key and sends nothing anywhere. */
export async function readAloud(chatId: string, markdown: string): Promise<void> {
  stopReading();
  const mine = turn;
  const texts = new ReplyReader().take({ id: 'reply', text: markdown, done: true });
  useReadAloud.setState({ chatId });
  try {
    for (const text of texts) {
      if (mine !== turn) return;
      await speech.read(text);
    }
  } catch (error) {
    console.warn('[voice] reading aloud failed', error);
    if (mine === turn) showToast('This phone could not read the reply aloud.');
  } finally {
    if (mine === turn) useReadAloud.setState({ chatId: null });
  }
}
