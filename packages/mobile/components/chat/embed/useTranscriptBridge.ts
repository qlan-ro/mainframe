import { useNativeMessageActions } from './useNativeMessageActions';
import { ApiRequestError } from '../../../lib/api';
import { setComposerQuote } from '../../../store/composer-quote';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import type { WebView } from 'react-native-webview';
import { getActiveBaseUrl, getActiveToken } from '../../../lib/auth';
import { decodeEmbedEvent, embedExternalLink } from '../../../lib/transcript-bridge';

import type { EmbedComposerCommand as ChatCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
type Command = ChatCommand | { type: 'init'; config: object } | { type: 'open-chat'; chatId: string };
type CommandOutcome =
  'accepted' | 'send_failed' | 'queued_message_gone' | 'rejected' | 'timeout' | 'page-reset' | 'unavailable';

function commandDiagnostic(command: Command, outcome: CommandOutcome, started: number) {
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1') {
    console.info('[shared transcript]', command.type, outcome, Date.now() - started);
  }
  return outcome;
}

type BridgeFailure =
  'startup-timeout' | 'connection-settings' | 'init-rejected' | 'init-timeout' | 'init-unavailable' | 'open-chat';

const emptyState = {
  chatId: '',
  load: 'idle',
  canSend: false,
  running: false,
  queuedCount: 0,
  hasMessages: false,
  stopping: false,
  contextPercent: undefined as number | undefined,
  queueRows: [] as NonNullable<Extract<ReturnType<typeof decodeEmbedEvent>, { type: 'chat-state' }>['queueRows']>,
};

export function useTranscriptBridge(
  document: string,
  chatId: string | undefined,
  theme: string,
  fontScale: number,
  generation: string,
) {
  const { ready, state, failure, setReadyGeneration, setState, setFailure } = usePageState(generation);
  const { web, request, acknowledge } = useBridgeRequests(document, generation);
  const { endpoint, opened } = useChatSelection({
    chatId: ready && !failure ? chatId : undefined,
    theme,
    fontScale,
    generation,
    request,
    setFailure,
  });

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
    state: ready ? state : emptyState,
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
  const [state, setState] = useState(emptyState);
  const [failure, setFailure] = useState<BridgeFailure | null>(null);
  useEffect(() => {
    setReadyGeneration('');
    setState(emptyState);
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
  setState: (state: typeof emptyState) => void;
  showActions: ReturnType<typeof useNativeMessageActions>;
};

function receiveTranscriptEvent(data: string, context: Receiver) {
  const {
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
  } = context;
  const event = decodeEmbedEvent(data);
  if (!event) return;
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1' && event.type === 'chat-state') {
    console.info('[shared transcript]', event.load, event.runState);
  }
  if (event.type === 'ready') {
    if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1') console.info('[shared transcript] page ready');
    setReadyGeneration(generation);
    setFailure((current) => (current === 'startup-timeout' ? null : current));
  }
  if (event.type === 'result') acknowledge(event.requestId, event.ok ? 'accepted' : (event.code ?? 'rejected'));
  if (event.type === 'chat-state' && event.chatId === chatId) {
    setState({
      chatId: event.chatId,
      load: event.load,
      canSend: event.canSend,
      running: event.runState === 'running',
      queuedCount: event.queuedCount,
      hasMessages: event.hasMessages,
      contextPercent: event.contextPercent,
      stopping: event.runState === 'cancelling',
      queueRows: event.queueRows ?? [],
    });
  }
  if (event.type === 'message-actions' && ready) showActions(event);
  if (event.type === 'open-session' && ready && event.chatId === chatId && chatId === opened.current) {
    if (event.targetChatId !== chatId)
      router.push({ pathname: '/chat/[chatId]', params: { chatId: event.targetChatId, kind: event.kind } });
  }
  if (event.type === 'quote' && ready && event.chatId === chatId && chatId === opened.current) {
    setComposerQuote(event.text);
  }
  if (event.type === 'open-link' && ready && chatId && chatId === opened.current && endpoint.current) {
    const url = embedExternalLink(event.url, document, endpoint.current);
    if (url) void Linking.openURL(url).catch(() => undefined);
  }
}

type Selection = {
  chatId?: string;
  theme: string;
  fontScale: number;
  generation: string;
  request: ReturnType<typeof useBridgeRequests>['request'];
  setFailure: (failure: BridgeFailure) => void;
};

function useChatSelection({ chatId, theme, fontScale, generation, request, setFailure }: Selection) {
  const appearance = useRef({ theme, fontScale });
  useEffect(() => {
    appearance.current = { theme, fontScale };
  }, [theme, fontScale]);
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
          ? { type: 'init', config: { version: 1, ...config, chatId, ...appearance.current } }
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

function useBridgeRequests(document: string, generation: string) {
  const web = useRef<WebView>(null);
  const sequence = useRef(0);
  const pending = useRef<{
    id: string;
    resolve: (outcome: CommandOutcome) => void;
    done: Promise<CommandOutcome>;
  } | null>(null);

  useEffect(
    () => () => {
      pending.current?.resolve('page-reset');
      pending.current = null;
    },
    [generation],
  );

  const acknowledge = (id: string, outcome: CommandOutcome) => {
    if (pending.current?.id !== id) return;
    const { resolve } = pending.current;
    pending.current = null;
    resolve(outcome);
  };

  const request = useCallback(
    async (command: Command, active: () => boolean = () => true): Promise<CommandOutcome> => {
      while (pending.current && active()) await pending.current.done;
      const started = Date.now();
      if (!web.current || !active()) return commandDiagnostic(command, 'unavailable', started);
      const id = String(++sequence.current);
      const message = JSON.stringify({ ...command, version: 1, requestId: id });
      let finish!: (outcome: CommandOutcome) => void;
      const done = new Promise<CommandOutcome>((resolve) => {
        finish = resolve;
      });
      const inject = () =>
        web.current?.injectJavaScript(
          `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptReceive?.(${message}); true;`,
        );
      const retry = command.type === 'send' ? setInterval(inject, 35000) : undefined;
      const timeout = command.type === 'send' ? undefined : setTimeout(() => acknowledge(id, 'timeout'), 35000);
      pending.current = {
        id,
        done,
        resolve: (outcome) => {
          clearTimeout(timeout);
          clearInterval(retry);
          finish(outcome);
        },
      };
      try {
        inject();
      } catch {
        acknowledge(id, 'unavailable');
      }
      const outcome = await done;
      if (outcome === 'queued_message_gone') throw new ApiRequestError(409, 'Conflict', outcome);
      if (outcome === 'page-reset' && command.type === 'send') {
        throw new Error('Delivery could not be confirmed. Check the conversation before sending again.');
      }
      return commandDiagnostic(command, outcome, started);
    },
    [document],
  );

  return { web, request, acknowledge };
}
