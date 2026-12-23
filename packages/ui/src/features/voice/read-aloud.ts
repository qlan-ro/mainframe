import { create } from 'zustand';
import { ReplyReader } from '@qlan-ro/mainframe-client-core/voice/speakable';
import { mfToast } from '@/lib/toast';
import { SystemSpeech } from './platform/system-speech';

export interface Reading {
  /** Where it is read: leaving that place stops it. */
  readonly place: string;
  readonly reply: string;
}

export const useReadAloud = create<{ readonly reading: Reading | null }>(() => ({ reading: null }));

/** The computer's one voice. A voice session reads its answers with it too. */
export const deviceSpeech = new SystemSpeech();

/** Quiets a voice session. The session sets it, so that a transcript can load without one. */
let hushSession = async () => {};
export const beforeReading = (hush: () => Promise<void>) => void (hushSession = hush);

let turn = 0;

export function stopReading(): void {
  turn++;
  if (useReadAloud.getState().reading === null) return;
  useReadAloud.setState({ reading: null });
  deviceSpeech.stop();
}

/** Reads one reply word for word in the computer's own voice. It needs no key and sends nothing anywhere. */
export async function readAloud(reading: Reading, markdown: string): Promise<void> {
  stopReading();
  await hushSession();
  const mine = ++turn;
  useReadAloud.setState({ reading });
  try {
    for (const text of new ReplyReader().take({ id: 'reply', text: markdown, done: true })) {
      if (mine !== turn) return;
      await deviceSpeech.read(text);
    }
  } catch (error) {
    console.warn('[voice] reading aloud failed', error);
    if (mine === turn) mfToast.error('This computer could not read the reply aloud.');
  } finally {
    if (mine === turn) useReadAloud.setState({ reading: null });
  }
}
