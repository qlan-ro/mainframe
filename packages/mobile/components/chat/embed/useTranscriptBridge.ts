import { useNativeMessageActions } from './useNativeMessageActions';
import { setComposerQuote } from '../../../store/composer-quote';
import { useTakenBack } from '../../../store/taken-back';
import { receiveSessionLists } from './session-lists';
import { composerDraftKey, earlierSends } from '../../../store/composer-drafts';
import { useChatsStore } from '../../../store/chats';
import { useServersStore } from '../../../store/servers';
import { useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { getActiveDaemonTarget } from '../../../lib/auth';
import { openPushedChat } from '../../../lib/open-push';
import {
  decodeEmbedEvent,
  emptyTranscriptState,
  type BridgeEvent,
  type BridgeFailure,
  type CommandOutcome,
} from '../../../lib/transcript-bridge';
import type { EmbedComposerCommand as ChatCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { useBridgeRequests } from './bridge-requests';
import { openEmbedLink } from './open-embed-link';
import { answerRules, type RulesRequest } from './rules-answer';
import { useSendCopies } from './useSendCopies';
import { usePreferenceDelivery, type Preferences } from './usePreferenceDelivery';

/** How the viewer wants the transcript shown; init carries it, and the host keeps the open page on it. */
export type TranscriptDisplay = Preferences & { theme: string; fontScale: number };

export function useTranscriptBridge(
  document: string,
  chatId: string | undefined,
  display: TranscriptDisplay,
  generation: string,
  bot?: string,
) {
  const { ready, state, failure, setReadyGeneration, setState, setFailure } = usePageState(generation);
  const { web, secret, request, acknowledge } = useBridgeRequests(document, generation);
  const trackSends = useSendCopies(generation);
  const page = { ready, generation, changed: state };
  const { showRunningSteps, showMentionedFiles } = display;
  const preferences = useMemo(() => ({ showRunningSteps, showMentionedFiles }), [showRunningSteps, showMentionedFiles]);
  const initialized = usePreferenceDelivery(preferences, page, request);
  const { endpoint, opened } = useChatSelection({
    chatId: ready && !failure ? chatId : undefined,
    bot,
    display,
    generation,
    request,
    setFailure,
    initialized,
  });
  useStartupTimeout(Boolean(document && !ready && !failure), generation, setFailure);
  const showActions = useNativeMessageActions(document, generation, opened, web, chatId);

  const receiver: Receiver = {
    document,
    secret,
    generation,
    chatId,
    ready,
    opened,
    endpoint,
    setReadyGeneration,
    setFailure,
    acknowledge,
    trackSends,
    setState,
    showActions,
    answerRules: (event) => void answerRules(event, request),
  };
  return {
    web,
    state: ready ? state : emptyTranscriptState,
    failure,
    receive: (data: string) => receiveTranscriptEvent(data, receiver),
    chatRequest: async (id: string, command: ChatCommand) => {
      const outcome = await request({ ...command, chatId: id }, () => ready && id === opened.current);
      return outcome === 'accepted' || (command.type === 'send' && outcome === 'send_failed');
    },
  };
}

function usePageState(generation: string) {
  const [readyGeneration, setReadyGeneration] = useState('');
  const ready = readyGeneration === generation;
  const [state, setState] = useState(emptyTranscriptState);
  const [failure, setFailure] = useState<BridgeFailure | null>(null);
  useEffect(() => {
    setReadyGeneration('');
    setState(emptyTranscriptState);
    setFailure(null);
  }, [generation]);
  return { ready, state, failure, setReadyGeneration, setState, setFailure };
}

export function useStartupTimeout(waiting: boolean, generation: string, setFailure: (failure: BridgeFailure) => void) {
  useEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => setFailure('startup-timeout'), 15000);
    return () => clearTimeout(timeout);
  }, [generation, waiting, setFailure]);
}

type Receiver = {
  document: string;
  secret: string;
  generation: string;
  chatId?: string;
  ready: boolean;
  opened: { current: string };
  endpoint: { current: string };
  setReadyGeneration: (generation: string) => void;
  setFailure: React.Dispatch<React.SetStateAction<BridgeFailure | null>>;
  acknowledge: ReturnType<typeof useBridgeRequests>['acknowledge'];
  trackSends: ReturnType<typeof useSendCopies>;
  setState: (state: typeof emptyTranscriptState) => void;
  showActions: ReturnType<typeof useNativeMessageActions>;
  answerRules: (event: RulesRequest) => void;
};

function transcriptState(event: Extract<BridgeEvent, { type: 'chat-state' }>): typeof emptyTranscriptState {
  return {
    chatId: event.chatId,
    load: event.load,
    canSend: event.canSend,
    gatePending: event.gatePending === true,
    running: event.runState === 'running',
    queuedCount: event.queuedCount,
    hasMessages: event.hasMessages,
    contextPercent: event.contextPercent,
    stopping: event.runState === 'cancelling',
    queueRows: event.queueRows ?? [],
    heldRows: event.heldRows ?? [],
  };
}

function receiveTranscriptEvent(data: string, context: Receiver) {
  const { document, generation, chatId, ready, opened, endpoint, setFailure } = context;
  const event = decodeEmbedEvent(data, context.secret);
  // `ready` comes without the secret, so a frame can repeat it; the page says it once.
  if (!event || (event.type === 'ready' && ready)) return;
  // Parked behind the list, the page keeps its chat: what changes there is current when it comes back.
  const followed = chatId ?? (opened.current || undefined);
  const current = ready && chatId === opened.current;
  if (event.type === 'archive-outdated') setFailure('archive-outdated');
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1' && event.type === 'chat-state') {
    console.info('[shared transcript]', event.load, event.runState);
  }
  if (event.type === 'ready') {
    if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1') console.info('[shared transcript] page ready');
    context.setReadyGeneration(generation);
    setFailure((failure) => (failure === 'startup-timeout' ? null : failure));
  }
  if (event.type === 'project-rules') context.answerRules(event);
  const answered =
    event.type === 'result'
      ? context.acknowledge(event.requestId, event.ok ? 'accepted' : (event.code ?? 'rejected'))
      : undefined;
  context.trackSends(event, answered);
  if (event.type === 'chat-state' && event.chatId === followed) context.setState(transcriptState(event));
  if ((event.type === 'message-actions' || event.type === 'link-actions') && ready) context.showActions(event);
  receiveSessionLists(event, followed);
  if (event.type === 'open-session' && current && event.chatId === chatId && event.targetChatId !== chatId) {
    const listed = useChatsStore.getState().chats.some(({ id }) => id === event.targetChatId);
    if (event.kind === 'place' && !listed) void openPushedChat(event.targetChatId);
    else router.push({ pathname: '/chat/[chatId]', params: { chatId: event.targetChatId, kind: event.kind } });
  }
  if (event.type === 'quote' && current && event.chatId === chatId) setComposerQuote(chatId, event.text);
  if (event.type === 'take-back' && current && event.chatId === chatId) useTakenBack.setState({ message: event });
  if (event.type === 'open-link' && current && chatId && endpoint.current)
    openEmbedLink(event.url, document, endpoint.current);
  return event;
}

type Selection = {
  chatId?: string;
  bot?: string;
  display: TranscriptDisplay;
  generation: string;
  request: ReturnType<typeof useBridgeRequests>['request'];
  setFailure: (failure: BridgeFailure) => void;
  initialized: (generation: string, preferences: Preferences) => void;
};

function useChatSelection({ chatId, bot, display, generation, request, setFailure, initialized }: Selection) {
  const latest = useRef(display);
  const named = useRef(bot);
  useEffect(() => {
    latest.current = display;
    named.current = bot;
  });
  const page = useRef(generation);
  const opened = useRef('');
  const endpoint = useRef('');
  const switching = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    page.current = generation;
    opened.current = '';
    endpoint.current = '';
    switching.current = Promise.resolve();
  }, [generation]);

  useEffect(() => {
    if (!chatId) return;
    let active = true;
    const selected = {
      chatId,
      named,
      generation,
      request,
      setFailure,
      initialized,
      display: latest,
      page,
      opened,
      endpoint,
    };
    switching.current = switching.current.then(() => selectChat(selected, () => active));
    return () => {
      active = false;
    };
  }, [chatId, request, generation, setFailure, initialized]);

  return { endpoint, opened };
}

type Selected = Omit<Selection, 'chatId' | 'bot' | 'display'> & {
  chatId: string;
  named: { current: string | undefined };
  display: { current: TranscriptDisplay };
  page: { current: string };
  opened: { current: string };
  endpoint: { current: string };
};

/** Inits the page with the chat on its first open, and switches the open page to it after that. */
async function selectChat(selected: Selected, active: () => boolean) {
  const { chatId, generation, request, setFailure, page, opened, endpoint } = selected;
  if (!active() || opened.current === chatId) return;
  const config = opened.current ? undefined : await daemonConnection().catch(() => null);
  if (config === null) {
    if (active()) setFailure('connection-settings');
    return;
  }
  if (!active()) return;
  if (config) endpoint.current = config.endpoint;
  const display = selected.display.current;
  const earlier = earlierSends(composerDraftKey(useServersStore.getState().activeId, chatId));
  const bot = selected.named.current;
  const carried = { ...(earlier.length && { sends: earlier }), ...(bot && { bot }) };
  const outcome = await request(
    config
      ? { type: 'init', config: { version: 1, ...config, chatId, ...display }, ...carried }
      : { type: 'open-chat', chatId, ...carried },
    active,
  ).catch(() => 'unavailable' as const);
  if (outcome === 'accepted') {
    if (page.current !== generation) return;
    opened.current = chatId;
    if (config) selected.initialized(generation, display);
  } else if (active()) {
    setFailure(config ? initFailure(outcome) : 'open-chat');
  }
}

function initFailure(outcome: CommandOutcome): BridgeFailure {
  if (outcome === 'rejected') return 'init-rejected';
  if (outcome === 'timeout') return 'init-timeout';
  return 'init-unavailable';
}

async function daemonConnection() {
  const { baseUrl, token, label } = await getActiveDaemonTarget();
  if (!baseUrl || !token) throw new Error('Pairing required');
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/') {
    throw new Error('Invalid worker address');
  }
  return { endpoint: url.origin, token, label: label || undefined };
}
