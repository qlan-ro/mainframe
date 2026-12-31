import type { Chat } from '@qlan-ro/mainframe-types';
import { EmbeddedComposer } from './EmbeddedComposer';
import { useCallback, useContext, useEffect, useId, useRef } from 'react';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Platform, StyleSheet, View } from 'react-native';
import { PortalHost } from 'react-native-teleport';
import { useUniwind } from 'uniwind';
import { ActiveTasksStrip } from '../ActiveTasksStrip';
import { AgentOutboxChip } from '../AgentOutboxChip';
import { ComputerStrip } from '../ComputerStrip';
import { ConnectionLine } from '../ConnectionLine';
import { NotifyCard } from '../NotifyCard';
import { CatchUpStrip } from '../CatchUpStrip';
import { EnvKeyStrip, TaskEnvKeyStrips } from '../EnvKeyStrip';
import { StoppedStrip } from '../StoppedStrip';
import { ChatQuotaPill } from '../ChatQuotaPill';
import { ChatBot } from '../chat-bot';
import { OpenedConversation } from '../../conversations/OpenedConversation';
import { ChatHeader } from '../ChatHeader';
import { ChatFindBar } from '../ChatFindBar';
import { KeyboardDock } from '../KeyboardDock';
import { AgentFooter, TaskFooter } from '../AgentFooter';
import { PageBar } from '../PageBar';
import { OfferNote, TakeBack } from './OfferNote';
import { ReadOnlyChat } from './ReadOnlyChat';
import { useChatsStore } from '../../../store/chats';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { usePushedRequest } from '../../../store/pushed-request';
import { PushedRequestCard } from './PushedRequestCard';
import { TranscriptFailure } from './TranscriptFailure';
import { useTranscriptHost } from './TranscriptHost';
import { useTaskResultToasts } from '../../../hooks/useTaskResultToasts';
import { useChatComputer } from '../../../hooks/useChatComputer';
import { useChatStanding } from '../../../hooks/useChatStanding';
import { useFollowMove } from '../../../hooks/useFollowMove';
import { useChatFind } from './useChatFind';
import { useChatPage } from './useChatPage';
import { useGoOn } from './useGoOn';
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
  const opened = useContext(OpenedConversation)?.bot;
  const bot = opened ?? standing.bots?.bots.find((item) => item.chatId === chatId);
  const named = usePushedRequest((s) => (s.request?.chatId === chatId ? s.request.session : undefined));
  const { theme } = useUniwind();
  const content = theme === 'dark' ? MV_DARK.content : MV_LIGHT.content;
  const hostName = useId();
  const focused = useIsFocused();
  const deactivate = useRef<() => void>(undefined);
  const { activate, state, failure, retry, request, find, pages } = useTranscriptHost();
  const search = useChatFind(chatId, focused, find);
  const { page, back, close, stop } = useChatPage(chatId, pages, focused && !readOnly && !standing.readOnly);
  useTaskResultToasts(chatId, focused);
  useFollowMove(chatId, chat, focused);
  useFocusEffect(
    useCallback(() => {
      deactivate.current = activate(chatId, hostName, bot?.name);
    }, [activate, chatId, hostName, bot?.name]),
  );
  // Retain the transcript in the departing native screen until it unmounts.
  useEffect(() => () => deactivate.current?.(), []);

  return (
    <ChatBot.Provider value={bot ?? null}>
      <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: content }}>
        {page ? (
          <PageBar page={page} chatTitle={chat?.title ?? 'this session'} onBack={back} onClose={close} />
        ) : (
          <ChatHeader
            openedTask={openedTask}
            readOnly={readOnly || !!standing.readOnly}
            shared={shared}
            fromChat={fromChat}
            chat={chat}
            title={chat ? undefined : named}
            isWorking={state.chatId === chatId && state.running}
            onSearch={search.available && !search.searching ? search.open : undefined}
          />
        )}
        {!page && <ChatQuotaPill adapterId={chat?.adapterId} />}
        <TranscriptRouteSlot {...{ hostName, focused, failure, retry }} />
        <ChatDock
          {...{ chatId, chat, readOnly, search, standing }}
          covered={page !== null}
          transcript={state}
          command={find.command}
          request={request}
        />
        {page?.kind === 'agent' && (
          <AgentFooter title={page.title} onStop={page.stop && stop} stopping={page.stop === 'stopping'} />
        )}
      </SafeAreaView>
    </ChatBot.Provider>
  );
}

type DockProps = {
  chatId: string;
  chat: Chat | undefined;
  readOnly: boolean;
  /** A page over the transcript has the screen. */
  covered: boolean;
  transcript: ReturnType<typeof useTranscriptHost>['state'];
  search: ReturnType<typeof useChatFind>;
  standing: Omit<ReturnType<typeof useChatStanding>, 'shared'>;
  command: ReturnType<typeof useTranscriptHost>['find']['command'];
  request: ReturnType<typeof useTranscriptHost>['request'];
};

function ChatDock({
  chatId,
  chat,
  readOnly,
  covered,
  transcript,
  search,
  standing: state,
  command,
  request,
}: DockProps) {
  const { readOnly: stopped, offer, ...standing } = state;
  const computer = useChatComputer(chatId);
  const current = transcript.chatId === chatId;
  const idle = current && transcript.canSend && !transcript.running && !transcript.stopping;
  const goOn = useGoOn(chatId, computer, request);
  return (
    <KeyboardDock>
      {search.searching && (
        <View style={covered ? styles.hidden : undefined}>
          <ChatFindBar
            state={search.state}
            query={search.query}
            onQuery={search.search}
            onStep={(direction) => command(chatId, direction)}
            onClose={search.close}
          />
        </View>
      )}
      {/* Hidden, not unmounted: the draft, its attachments and any quote wait for the find bar or the page to close. */}
      <View style={search.searching || covered ? styles.hidden : styles.dockBody}>
        <ComputerStrip
          {...computer}
          onContinue={idle && !readOnly && !stopped && !chat?.stoppedBy ? goOn : undefined}
        />
        {!readOnly && !stopped && <StoppedStrip chat={chat} />}
        {!readOnly && !stopped && <CatchUpStrip chat={chat} />}
        {!stopped && <EnvKeyStrip chat={chat} />}
        {!stopped && <TaskEnvKeyStrips chatId={chatId} />}
        <ReadingBar chatId={chatId} />
        <PushedRequestCard
          chatId={chatId}
          loaded={current && transcript.load === 'ready'}
          pending={transcript.gatePending}
        />
        <ConnectionLine />
        {(readOnly || stopped) && <ActiveTasksStrip chatId={chatId} />}
        {readOnly ? (
          <TaskFooter chat={chat} />
        ) : stopped ? (
          <ReadOnlyChat chatId={chatId} note={stopped}>
            <TakeBack takeBack={offer?.takeBack} />
          </ReadOnlyChat>
        ) : (
          <>
            <NotifyCard working={current && transcript.running} />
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
