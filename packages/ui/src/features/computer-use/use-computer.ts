import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { ComputerState } from '@qlan-ro/mainframe-types';
import { followComputer, type ComputerFollower } from '@qlan-ro/mainframe-client-core/computer/follow';
import {
  computerNotice,
  CONTINUE_TEXT,
  createReadEndings,
  type ComputerNotice,
} from '@qlan-ro/mainframe-client-core/computer/notice';
import { onUserSent } from '@/features/chat/controller/user-sent';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { computerApi } from '@/lib/api/computer';
import { daemonWs } from '@/lib/daemon/ws-client';

const endings = createReadEndings();

const onEvent: typeof daemonWs.onEvent = (listener) => daemonWs.onEvent(listener);
const NOTHING = {};
const absent: ComputerFollower<ComputerState> = {
  subscribe: () => () => {},
  get: () => NOTHING,
  refresh: async () => {},
};

/** Where Computer Use stands on the active worker. */
export function useComputerHost() {
  const follower = useMemo(() => followComputer(computerApi.host, onEvent), []);
  const { value: host, error } = useSyncExternalStore(follower.subscribe, follower.get);
  return { host, error, refresh: follower.refresh };
}

/** The apps a person always allows. The daemon says so when the list changes. */
export function useAlwaysAllowedApps() {
  const follower = useMemo(() => followComputer(computerApi.alwaysAllowed, onEvent), []);
  const { value: apps, error } = useSyncExternalStore(follower.subscribe, follower.get);
  return { apps, error, refresh: follower.refresh };
}

export interface ChatComputer {
  notice: ComputerNotice | null;
  stop: () => Promise<'unconfirmed'>;
  dismiss: () => void;
  /** Sends the agent on after an ending. It asks for the app again itself. */
  goOn: () => Promise<void>;
}

/** What the chat has to say of its Mac app. An ending goes once the person has read it or writes on. */
export function useChatComputer(chatId: string | undefined): ChatComputer {
  const saved = chatId && !chatId.startsWith('__LOCALID_') ? chatId : undefined;
  const follower = useMemo(
    () => (saved ? followComputer(() => computerApi.state(saved), onEvent, saved) : absent),
    [saved],
  );
  const { value } = useSyncExternalStore(follower.subscribe, follower.get);
  const read = useSyncExternalStore(endings.subscribe, () => endings.get(saved ?? ''));
  const notice = useMemo(() => computerNotice(value), [value]);

  useEffect(() => {
    if (saved) endings.saw(saved, value);
  }, [saved, value]);
  useEffect(() => (saved ? onUserSent(saved, () => endings.dismiss(saved, notice)) : undefined), [saved, notice]);

  return {
    notice: notice?.kind === 'ended' && notice.text === read ? null : notice,
    // The row itself then says that it stopped, so no toast does.
    stop: async () => {
      if (saved) await computerApi.stop(saved);
      await follower.refresh();
      return 'unconfirmed';
    },
    dismiss: () => endings.dismiss(saved ?? '', notice),
    goOn: async () => {
      const controller = saved && chatControllerRegistry.get(saved);
      if (!controller) return;
      const { outcome } = await controller.sendKeyed(CONTINUE_TEXT, crypto.randomUUID());
      const sent = await outcome;
      if (sent.kind === 'inserted') return;
      endings.undo(saved);
      throw sent.error;
    },
  };
}
