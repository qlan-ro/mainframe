import { useChatsStore } from '../../store/chats';
import type { ChatSessionSink } from './session-types';

export function storeSink(chatId: string): ChatSessionSink {
  const store = () => useChatsStore.getState();
  return {
    setMessages: (messages) => store().setMessages(chatId, messages),
    setRunState: (state) => store().setRunState(chatId, state),
    setGate: (gate) => store().setPendingGate(chatId, gate),
    replayComplete: () => store().markHistoryLoaded(chatId),
    setHistory: (history) => store().setHistory(chatId, history),
    publishTranscript: ({ messages, runState, historyLoaded, history }) => {
      useChatsStore.setState((state) => {
        const runStates = new Map(state.runStates);
        const loaded = new Set(state.historyLoaded);
        if (runState) runStates.set(chatId, runState);
        else runStates.delete(chatId);
        if (historyLoaded) loaded.add(chatId);
        else loaded.delete(chatId);
        return {
          messages: new Map(state.messages).set(chatId, messages),
          runStates,
          historyLoaded: loaded,
          history: new Map(state.history).set(chatId, { ...history, loading: false }),
        };
      });
    },
  };
}
