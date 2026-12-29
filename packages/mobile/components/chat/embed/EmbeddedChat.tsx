import type { Chat } from '@qlan-ro/mainframe-types';
import { EmbeddedComposer } from './EmbeddedComposer';
import { useCallback, useEffect, useId, useRef } from 'react';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Platform, StyleSheet, View } from 'react-native';
import { PortalHost } from 'react-native-teleport';
import { useUniwind } from 'uniwind';
import { ActiveTasksStrip } from '../ActiveTasksStrip';
import { AgentOutboxChip } from '../AgentOutboxChip';
import { ComputerStrip } from '../ComputerStrip';
import { StoppedStrip } from '../StoppedStrip';
import { ChatQuotaPill } from '../ChatQuotaPill';
import { ChatHeader } from '../ChatHeader';
import { ChatFindBar } from '../ChatFindBar';
import { KeyboardDock } from '../KeyboardDock';
import { ReadOnlyFooter } from '../ReadOnlyFooter';
import { OfferNote, TakeBack } from './OfferNote';
import { ReadOnlyChat } from './ReadOnlyChat';
import { useChatsStore } from '../../../store/chats';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { TranscriptFailure } from './TranscriptFailure';
import { useTranscriptHost } from './TranscriptHost';
import { useTaskResultToasts } from '../../../hooks/useTaskResultToasts';
import { useChatComputer } from '../../../hooks/useChatComputer';
import { useChatStanding } from '../../../hooks/useChatStanding';
import { useFollowMove } from '../../../hooks/useFollowMove';
import { useChatFind } from './useChatFind';
import { ReadingBar } from '../../voice/ReadingBar';

export function EmbeddedChat({
  chatId,
  readOnly,
  openedTask,
  fromChat,
}: {
  chatId: string;
  readOnly: boolean;
  openedTask?: boolean;
  fromChat?: boolean;
}) {
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  const { shared, ...standing } = useChatStanding(readOnly ? undefined : chat);
  const { theme } = useUniwind();
  const content = theme === 'dark' ? MV_DARK.content : MV_LIGHT.content;
  const hostName = useId();
  const focused = useIsFocused();
  const deactivate = useRef<() => void>(undefined);
  const { activate, state, failure, retry, find } = useTranscriptHost();
  const search = useChatFind(chatId, focused, find);
  useTaskResultToasts(chatId, focused);
  useFollowMove(chatId, chat, focused);
  useFocusEffect(
    useCallback(() => {
      deactivate.current = activate(chatId, hostName);
    }, [activate, chatId, hostName]),
  );
  // Retain the transcript in the departing native screen until it unmounts.
  useEffect(() => () => deactivate.current?.(), []);

  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: content }}>
      <ChatHeader
        openedTask={openedTask}
        readOnly={readOnly || !!standing.readOnly}
        shared={shared}
        fromChat={fromChat}
        chat={chat}
        isWorking={state.chatId === chatId && state.running}
        onSearch={search.available && !search.searching ? search.open : undefined}
      />
      <ChatQuotaPill adapterId={chat?.adapterId} />
      <TranscriptRouteSlot {...{ hostName, focused, failure, retry }} />
      <ChatDock {...{ chatId, chat, readOnly, search, standing }} command={find.command} />
    </SafeAreaView>
  );
}

type DockProps = {
  chatId: string;
  chat: Chat | undefined;
  readOnly: boolean;
  search: ReturnType<typeof useChatFind>;
  standing: Omit<ReturnType<typeof useChatStanding>, 'shared'>;
  command: ReturnType<typeof useTranscriptHost>['find']['command'];
};

function ChatDock({ chatId, chat, readOnly, search, standing: state, command }: DockProps) {
  const { readOnly: stopped, offer, ...standing } = state;
  const computer = useChatComputer(chatId);
  return (
    <KeyboardDock>
      {search.searching && (
        <ChatFindBar
          state={search.state}
          query={search.query}
          onQuery={search.search}
          onStep={(direction) => command(chatId, direction)}
          onClose={search.close}
        />
      )}
      {/* Hidden, not unmounted: the draft, its attachments and any quote wait for the find bar to close. */}
      <View style={search.searching ? styles.hidden : styles.dockBody}>
        <ComputerStrip {...computer} />
        {!readOnly && !stopped && <StoppedStrip chat={chat} />}
        <ReadingBar chatId={chatId} />
        {(readOnly || stopped) && <ActiveTasksStrip chatId={chatId} />}
        {readOnly ? (
          <ReadOnlyFooter />
        ) : stopped ? (
          <ReadOnlyChat chatId={chatId} note={stopped}>
            <TakeBack takeBack={offer?.takeBack} />
          </ReadOnlyChat>
        ) : (
          <>
            {offer && <OfferNote {...offer} />}
            <EmbeddedComposer
              activity={
                <>
                  <ActiveTasksStrip chatId={chatId} />
                  <AgentOutboxChip chatId={chatId} />
                </>
              }
              chatId={chatId}
              chat={chat}
              {...standing}
              onWrote={computer.dismiss}
            />
          </>
        )}
      </View>
    </KeyboardDock>
  );
}

function TranscriptRouteSlot({
  hostName,
  focused,
  failure,
  retry,
}: {
  hostName: string;
  focused: boolean;
  failure: ReturnType<typeof useTranscriptHost>['failure'];
  retry: () => void;
}) {
  return (
    <View className="flex-1 overflow-hidden bg-mv-content" pointerEvents={focused ? 'auto' : 'none'}>
      <PortalHost name={hostName} style={styles.transcript} />
      {failure && <TranscriptFailure failure={failure} retry={retry} />}
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { display: 'none' },
  // Only the open queue list inside gives way; the composer keeps its size.
  dockBody: { flexShrink: 1 },
  // Leave the iOS edge recognizer room beside the WebView's scroll view.
  transcript: { position: 'absolute', top: 0, bottom: 0, start: Platform.OS === 'ios' ? 12 : 0, end: 0 },
});
