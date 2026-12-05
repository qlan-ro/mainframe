import { beforeEach, expect, it } from 'vitest';
import { useChatsStore } from '../../../store/chats';
import { storeSink } from '../session-store-sink';

beforeEach(() =>
  useChatsStore.setState({
    messages: new Map(),
    runStates: new Map(),
    historyLoaded: new Set(),
    pendingPermissions: new Map(),
  }),
);

it('publishes messages, run state and history loaded in one real store notification', () => {
  const seen: unknown[] = [];
  const unsubscribe = useChatsStore.subscribe((state) =>
    seen.push({
      messages: state.messages.get('chat'),
      state: state.runStates.get('chat'),
      loaded: state.historyLoaded.has('chat'),
    }),
  );
  storeSink('chat').publishTranscript({
    messages: [],
    runState: 'idle',
    historyLoaded: true,
    history: { hasMore: false },
  });
  expect(seen).toEqual([{ messages: [], state: 'idle', loaded: true }]);
  unsubscribe();
});

it('leaves permissions and other chats untouched while publishing', () => {
  const permissions = new Map();
  useChatsStore.setState({ pendingPermissions: permissions, runStates: new Map([['other', 'running']]) });
  storeSink('chat').publishTranscript({
    messages: [],
    runState: null,
    historyLoaded: false,
    history: { hasMore: false },
  });
  expect(useChatsStore.getState().pendingPermissions).toBe(permissions);
  expect(useChatsStore.getState().runStates.get('other')).toBe('running');
  expect(useChatsStore.getState().runStates.has('chat')).toBe(false);
});
