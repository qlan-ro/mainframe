import { randomUUID } from 'expo-crypto';
import { CONTINUE_TEXT } from '@qlan-ro/mainframe-client-core/computer/notice';
import type { ChatComputer } from '../../../hooks/useChatComputer';
import { showToast } from '../../../store/toast';
import type { useTranscriptHost } from './TranscriptHost';

/** Sends the agent on after it lost its app. It asks for the app again itself. */
export function useGoOn(
  chatId: string,
  { dismiss, undo }: Pick<ChatComputer, 'dismiss' | 'undo'>,
  request: ReturnType<typeof useTranscriptHost>['request'],
) {
  return () => {
    dismiss();
    void request(chatId, { type: 'send', key: randomUUID(), text: CONTINUE_TEXT }).then((sent) => {
      if (sent) return;
      undo();
      showToast('Couldn’t continue');
    });
  };
}
