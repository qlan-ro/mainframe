import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { followComputer } from '@qlan-ro/mainframe-client-core/computer/follow';
import { computerNotice, createReadEndings } from '@qlan-ro/mainframe-client-core/computer/notice';
import { getComputerState, stopComputer } from '../lib/api';
import { daemonClient } from '../lib/daemon-client';

const endings = createReadEndings();

/** What the chat has to say of its Mac app. An ending goes once the person has read it or writes on. */
export function useChatComputer(chatId: string) {
  const follower = useMemo(
    () =>
      followComputer(
        () => getComputerState(chatId),
        (listener) => daemonClient.onEvent(listener),
        chatId,
      ),
    [chatId],
  );
  const { value } = useSyncExternalStore(follower.subscribe, follower.get);
  const read = useSyncExternalStore(endings.subscribe, () => endings.get(chatId));
  const notice = useMemo(() => computerNotice(value), [value]);
  useEffect(() => endings.saw(chatId, value), [chatId, value]);

  return {
    notice: notice?.kind === 'ended' && notice.text === read ? null : notice,
    stop: async () => {
      await stopComputer(chatId);
      await follower.refresh();
    },
    dismiss: () => endings.dismiss(chatId, notice),
    undo: () => endings.undo(chatId),
  };
}

export type ChatComputer = ReturnType<typeof useChatComputer>;
