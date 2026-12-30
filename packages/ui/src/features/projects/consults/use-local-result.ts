import { useEffect, useMemo } from 'react';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AcpChatController } from '../../chat/controller/acp-chat-controller';
import { isRunningFromState } from '../../chat/runtime/chat-extras';
import { useControllerState } from '../../chat/runtime/use-chat-thread-runtime';
import { useNativeThreadMessages } from '../../chat/runtime/use-native-thread-messages';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { useChatController } from '../../sessions/runtime/use-chat-controller';
import type { ConsultResult } from './consult-result';

function useFirstTurn(chatId: string, state: ChatThreadState, running: boolean) {
  const messages = useNativeThreadMessages(state);
  return useMemo(() => {
    const scope = { rootThreadId: chatId, ancestors: [], pendingToolIds: new Set<string>(), isRunning: running };
    const model = buildTurns(messages, scope);
    const first = model.turns.values().next().value;
    const answer = [...model.slices.values()]
      .filter((slice) => slice.turnKey === first?.key)
      .flatMap((slice) => slice.answer.flatMap(({ part }) => (part.type === 'text' ? [part.text] : [])))
      .join('\n\n');
    const brokeOff = !first && messages.some((message) => messageMeta(message)?.errorText !== undefined);
    return { answer, ended: brokeOff ? 'error' : first?.ended };
  }, [messages, running, chatId]);
}

function resultOf(
  state: ChatThreadState,
  { answer, ended }: ReturnType<typeof useFirstTurn>,
  running: boolean,
  waits: string,
) {
  const say = (status: string, more: Partial<ConsultResult> = {}): ConsultResult => ({
    answer,
    status,
    settled: false,
    ...more,
  });
  if (Object.keys(state.interactions.permissions).length) return say(waits, { tone: 'warning' });
  if (state.loadState.type === 'error') return say('Couldn’t load the answer', { tone: 'fail' });
  if (ended === 'stopped') return say('Stopped', { tone: 'warning', settled: true });
  if (ended === 'error') return say('Failed', { tone: 'fail', settled: true });
  if (running) return say('Working…');
  if (state.loadState.type !== 'ready') return say('Loading…');
  if (answer) return { answer, settled: true };
  return ended ? say('No answer', { settled: true }) : say('Waiting for an answer…');
}

/** The answer of a consult on this worker, attached to its session only until it settles. */
export function useLocalResult(chatId: string, waits = 'Waits for your answer') {
  const controller: AcpChatController = useChatController(chatId, useDaemonPort());
  const state = useControllerState(controller);
  const running = isRunningFromState(state);
  const result = resultOf(state, useFirstTurn(chatId, state, running), running, waits);
  const { settled } = result;
  useEffect(() => {
    if (settled) return;
    void controller.load();
    const stop = controller.subscribeLive();
    const release = controller.holdActive();
    return () => {
      release();
      stop();
    };
  }, [controller, settled]);
  return { result, running, stop: () => void controller.cancel() };
}
