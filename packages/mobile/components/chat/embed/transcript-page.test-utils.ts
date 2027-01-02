import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';
import { openPushedChat } from '../../../lib/open-push';
import { useTranscriptBridge, type TranscriptDisplay } from './useTranscriptBridge';

vi.mock('../../../lib/open-push', () => ({ openPushedChat: vi.fn() }));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
const { secrets, disk } = vi.hoisted(() => ({ secrets: new Map<string, string>(), disk: new Map<string, string>() }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => secrets.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void secrets.set(key, value),
  deleteItemAsync: async (key: string) => void secrets.delete(key),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
  },
}));

export { openPushedChat };
export const DOCUMENT = 'http://127.0.0.1:39827/transcript.html';
export const image = { name: 'a.png', mediaType: 'image/png', base64: 'aGVsbG8=' };

const DISPLAY: TranscriptDisplay = { theme: 'light', fontScale: 1, showRunningSteps: false, showMentionedFiles: false };

type Bridge = ReturnType<typeof useTranscriptBridge>;
type ChatCommand = Parameters<Bridge['chatRequest']>[1];
export type PageProps = { chatId?: string; generation: string; display?: Partial<TranscriptDisplay> };

function decode(script: string) {
  return JSON.parse(/mainframeTranscriptReceive\?\.\((.*)\); true;$/.exec(script)![1]);
}

/** The transcript page behind a bridge: what the phone wrote to it, its events, and its replies. */
export function attachPage(hook: { result: { current: Bridge } }, { web = true } = {}) {
  let secret: string | undefined;
  const injectJavaScript = vi.fn((script: string) => {
    secret ??= /"secret":"([^"]+)"/.exec(script)?.[1];
  });
  if (web) hook.result.current.web.current = { injectJavaScript } as unknown as NonNullable<Bridge['web']['current']>;
  const scripts = () => injectJavaScript.mock.calls.map(([script]) => String(script));
  const written = () =>
    scripts().map((script) => {
      const { secret: _, ...command } = decode(script);
      return command;
    });
  /** What a frame inside the page can post: everything but the page's secret. */
  const receiveFromFrame = (event: object) => hook.result.current.receive(JSON.stringify({ version: 1, ...event }));
  const receive = (event: object) => receiveFromFrame({ ...event, secret });
  const emit = (event: object) => act(async () => void receive(event));
  const ack = (type: string, reply: object = { ok: true }) =>
    emit({
      type: 'result',
      requestId: written()
        .filter((command) => command.type === type)
        .at(-1).requestId,
      ...reply,
    });
  const request = (command: ChatCommand, chatId = 'first') => {
    const settled = { value: undefined as unknown };
    const promise = hook.result.current.chatRequest(chatId, command);
    promise.then(
      (value) => (settled.value = value),
      (error) => (settled.value = error),
    );
    return Object.assign(promise, { settled });
  };
  return {
    injectJavaScript,
    scripts,
    written,
    types: () => written().map(({ type }) => type),
    receive,
    receiveFromFrame,
    emit,
    ack,
    request,
  };
}

/** A bridge for chat `first` on page `page` unless told otherwise, with the page attached. */
export function renderTranscriptPage(initial: Partial<PageProps> = {}, options?: { web?: boolean }) {
  let props: PageProps = { chatId: 'first', generation: 'page', ...initial };
  const hook = renderHook(
    ({ chatId, generation, display }: PageProps) =>
      useTranscriptBridge(DOCUMENT, chatId, { ...DISPLAY, ...display }, generation),
    { initialProps: props },
  );
  const change = (next: Partial<PageProps>) => act(async () => hook.rerender((props = { ...props, ...next })));
  return { ...hook, ...attachPage(hook, options), change };
}

export function chatState(fields: object = {}) {
  return {
    type: 'chat-state',
    chatId: 'first',
    load: 'ready',
    runState: 'idle',
    canSend: true,
    hasMessages: false,
    queuedCount: 0,
    ...fields,
  };
}
