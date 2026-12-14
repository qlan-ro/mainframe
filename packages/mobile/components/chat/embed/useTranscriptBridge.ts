import { useNativeMessageActions } from './useNativeMessageActions';
import { setComposerQuote } from '../../../store/composer-quote';
import { receiveSessionLists } from './session-lists';
import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { getActiveBaseUrl, getActiveToken } from '../../../lib/auth';
import {
  decodeEmbedEvent,
  embedExternalLink,
  emptyTranscriptState,
  type BridgeEvent,
  type BridgeFailure,
  type CommandOutcome,
} from '../../../lib/transcript-bridge';
import type { EmbedComposerCommand as ChatCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { useBridgeRequests } from './bridge-requests';

export function useTranscriptBridge(
  document: string,
  chatId: string | undefined,
  theme: string,
  fontScale: number,
  showRunningSteps: boolean,
  generation: string,
) {
  const { ready, state, failure, setReadyGeneration, setState, setFailure } = usePageState(generation);
  const { web, request, acknowledge } = useBridgeRequests(document, generation);
  const { endpoint, opened } = useChatSelection({
    chatId: ready && !failure ? chatId : undefined,
    display: { theme, fontScale, showRunningSteps },
    generation,
    request,
    setFailure,
  });
  usePreferences(showRunningSteps, ready, request);

  useStartupTimeout(Boolean(document && !ready && !failure), generation, setFailure);

  const showActions = useNativeMessageActions(document, generation, opened, web, chatId);

  const receiver: Receiver = {
    document,
    generation,
    chatId,
    ready,
    opened,
    endpoint,
    setReadyGeneration,
    setFailure,
    acknowledge,
    setState,
    showActions,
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

function useStartupTimeout(waiting: boolean, generation: string, setFailure: (failure: BridgeFailure) => void) {
  useEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => setFailure('startup-timeout'), 15000);
    return () => clearTimeout(timeout);
  }, [generation, waiting, setFailure]);
}

type Receiver = {
  document: string;
  generation: string;
  chatId?: string;
  ready: boolean;
  opened: { current: string };
  endpoint: { current: string };
  setReadyGeneration: (generation: string) => void;
  setFailure: React.Dispatch<React.SetStateAction<BridgeFailure | null>>;
  acknowledge: ReturnType<typeof useBridgeRequests>['acknowledge'];
  setState: (state: typeof emptyTranscriptState) => void;
  showActions: ReturnType<typeof useNativeMessageActions>;
};

function transcriptState(event: Extract<BridgeEvent, { type: 'chat-state' }>): typeof emptyTranscriptState {
  return {
    chatId: event.chatId,
    load: event.load,
    canSend: event.canSend,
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
  const event = decodeEmbedEvent(data);
  if (!event) return;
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
  if (event.type === 'result') context.acknowledge(event.requestId, event.ok ? 'accepted' : (event.code ?? 'rejected'));
  if (event.type === 'chat-state' && event.chatId === followed) context.setState(transcriptState(event));
  if (event.type === 'message-actions' && ready) context.showActions(event);
  receiveSessionLists(event, followed);
  if (event.type === 'open-session' && current && event.chatId === chatId && event.targetChatId !== chatId) {
    router.push({ pathname: '/chat/[chatId]', params: { chatId: event.targetChatId, kind: event.kind } });
  }
  if (event.type === 'quote' && current && event.chatId === chatId) setComposerQuote(event.text);
  if (event.type === 'open-link' && current && chatId && endpoint.current) {
    const url = embedExternalLink(event.url, document, endpoint.current);
    if (url) void Linking.openURL(url).catch(() => undefined);
  }
  return event;
}

type Selection = {
  chatId?: string;
  display: { theme: string; fontScale: number; showRunningSteps: boolean };
  generation: string;
  request: ReturnType<typeof useBridgeRequests>['request'];
  setFailure: (failure: BridgeFailure) => void;
};

/** A changed choice goes to the page that is up; a page still loading takes it with its init. */
function usePreferences(showRunningSteps: boolean, ready: boolean, request: Selection['request']) {
  const delivered = useRef(showRunningSteps);
  useEffect(() => {
    if (delivered.current === showRunningSteps) return;
    delivered.current = showRunningSteps;
    if (ready) void request({ type: 'preferences', showRunningSteps }).catch(() => undefined);
  }, [ready, showRunningSteps, request]);
}

function useChatSelection({ chatId, display, generation, request, setFailure }: Selection) {
  const latest = useRef(display);
  useEffect(() => {
    latest.current = display;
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
    switching.current = switching.current.then(async () => {
      if (!active || opened.current === chatId) return;
      const config = opened.current ? undefined : await daemonConnection().catch(() => null);
      if (config === null) {
        if (active) setFailure('connection-settings');
        return;
      }
      if (!active) return;
      if (config) endpoint.current = config.endpoint;
      const outcome = await request(
        config
          ? { type: 'init', config: { version: 1, ...config, chatId, ...latest.current } }
          : { type: 'open-chat', chatId },
        () => active,
      ).catch(() => 'unavailable' as const);
      if (outcome === 'accepted') {
        if (page.current === generation) opened.current = chatId;
      } else if (active) {
        setFailure(config ? initFailure(outcome) : 'open-chat');
      }
    });
    return () => {
      active = false;
    };
  }, [chatId, request, generation, setFailure]);

  return { endpoint, opened };
}

function initFailure(outcome: CommandOutcome): BridgeFailure {
  if (outcome === 'rejected') return 'init-rejected';
  if (outcome === 'timeout') return 'init-timeout';
  return 'init-unavailable';
}

async function daemonConnection() {
  const [baseUrl, token] = await Promise.all([getActiveBaseUrl(), getActiveToken()]);
  if (!baseUrl || !token) throw new Error('Pairing required');
  const url = new URL(baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.href !== url.origin + '/') {
    throw new Error('Invalid daemon origin');
  }
  return { endpoint: url.origin, token };
}
