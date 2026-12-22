/**
 * The real sessions runtime, coordinator, controller and submit path over a fake network.
 * Import it before any module it replaces.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { VirtuosoMockContext } from 'react-virtuoso';
import { AssistantRuntimeProvider, useAui, type AssistantClient } from '@assistant-ui/react';
import { PROMPT_REFUSED, type Chat, type PromptRequest } from '@qlan-ro/mainframe-types';

vi.mock('@/lib/api/chats');
vi.mock('@/lib/api/attachments', () => ({ uploadAttachments: vi.fn() }));
vi.mock('@/lib/api/projects', () => ({ getProjects: vi.fn(async () => []) }));
const toast = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  dismissIfActive: vi.fn(),
}));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    connected: true,
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
    onEvent: () => () => {},
    subscribeConnection: () => () => {},
  },
}));
const prompt = vi.hoisted(() => vi.fn());
vi.mock('@/lib/daemon/acp-clients', () => ({
  getAcpFacadeClient: () => ({
    ensureConnected: async () => undefined,
    onSessionUpdate: () => () => {},
    onPermissionRequest: () => () => {},
    onElicitationRequest: () => () => {},
    onRequestCancelled: () => () => {},
    onGap: () => () => {},
    prompts: {
      extensions: { delivery: ['hold', 'steer', 'steer_only'], attachmentIds: true },
      start: prompt,
    },
    cancel: vi.fn(),
    resume: async () => ({}),
    respondPermission: vi.fn(),
  }),
  resetAcpFacadeClients: vi.fn(),
}));
vi.mock('@/lib/daemon/acp-sessions', () => ({
  createAcpSession: vi.fn(),
  resolveChatCwd: async () => '/projects/p1',
}));
vi.mock('@/lib/daemon/acp-session-config', () => ({ applySetupConfig: vi.fn() }));
// Nothing here may reach a daemon.
const network = vi.fn(() => Promise.reject(new TypeError('no network in this test')));
vi.stubGlobal('fetch', network);
vi.stubGlobal('WebSocket', network);

import * as chatsApi from '@/lib/api/chats';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { applySetupConfig } from '@/lib/daemon/acp-session-config';
import { uploadAttachments } from '@/lib/api/attachments';
import { TooltipProvider } from '@/components/ui/tooltip';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useSubmitComposition, type SubmitComposition } from '@/features/chat/composer/segments/use-submit-composition';
import { sessionReferencesFor, useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { UnsentNotices } from '@/features/chat/composer/unsent/UnsentNotices';
import { useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { sendRemedyOf } from '@/features/chat/controller/describe-send-error';
import { SendFailureNotice } from '@/features/chat/messages/SendFailureNotice';
import { useChatExtras } from '@/features/chat/runtime/chat-extras';
import { ChatThread } from '@/features/chat/thread/ChatThread';
import { ChatTabBody } from '@/features/workspace-chat/ChatTabBody';
import { SideChatTabBody } from '@/features/workspace-chat/SideChatTabBody';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDraftRow, type DraftRowState } from '../../sidebar/use-draft-row';
import { chatControllerRegistry } from '../chat-controller-registry';
import { DaemonPortProvider } from '../daemon-port-context';
import { setDraftConfig, type DraftCfg } from '../draft-config';
import { useSessionsThreadList } from '../use-sessions-thread-list';

export { prompt, toast };
export const PORT = 1;
export const LOCAL = getActiveDaemon();
export const SETUP: DraftCfg = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'sonnet',
  permissionMode: 'default',
  planMode: false,
  effort: null,
  fast: false,
  ultracode: false,
  adaptiveThinking: false,
};
export const refusal = (reason: string, extra: object = { neverDelivered: true }) => ({
  code: PROMPT_REFUSED,
  message: 'prompt failed',
  data: { '_mainframe.dev': { reason, ...extra } },
});
/** Refused without ruling out that the agent got it. */
export const UNCONFIRMED = refusal('Could not confirm that the agent received this message', {});

interface Live {
  client: AssistantClient;
  submit: SubmitComposition;
  row: DraftRowState;
}
const live = {} as { current: Live };
const NO_FILTER = new Set<string>();

/** The failed messages' own notices, as the transcript draws them. */
function Bubbles() {
  const pending = Object.values(useChatExtras()?.state.pendingUserMessages ?? {});
  return pending
    .filter(({ status }) => status === 'failed')
    .map(({ clientId, error, attachmentsRestored }) => (
      <SendFailureNotice
        key={clientId}
        error=""
        clientId={clientId}
        remedy={sendRemedyOf(error)}
        attachmentsRestored={attachmentsRestored}
      />
    ));
}

function Body({ tabId, liveRef }: { tabId?: string; liveRef: typeof live }) {
  liveRef.current = { client: useAui(), submit: useSubmitComposition(), row: useDraftRow([], NO_FILTER) };
  return (
    <>
      <section aria-label="main">
        <UnsentNotices />
      </section>
      {tabId !== undefined && (
        <>
          <section aria-label="chat column">
            <ChatThread />
          </section>
          <section aria-label="tab">
            {tabId && <ChatTabBody chatId={tabId} active tab={{ id: tabId, kind: 'chat', title: 'Chat' }} />}
          </section>
          <section aria-label="side chat">
            <SideChatTabBody chatId="side-1" active />
          </section>
        </>
      )}
      <Bubbles />
    </>
  );
}

function Root({ tabId, extra }: { tabId?: string; extra?: ReactNode }) {
  return (
    <AssistantRuntimeProvider runtime={useSessionsThreadList()}>
      <TooltipProvider>
        <Body tabId={tabId} liveRef={live} />
        {extra}
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

/** With a height, for the transcript's virtualized list to draw its rows in. */
const tree = (tabId?: string, extra?: ReactNode) => (
  <VirtuosoMockContext.Provider value={{ viewportHeight: 600, itemHeight: 60 }}>
    <DaemonPortProvider port={PORT}>
      <Root tabId={tabId} extra={extra} />
    </DaemonPortProvider>
  </VirtuosoMockContext.Provider>
);

/** Mounts the runtime, with `extra` inside it; `showChat` adds the chat column, a side chat's tab and the given chat's own tab. */
export function mount(extra?: ReactNode) {
  const { rerender, unmount } = render(tree(undefined, extra));
  return {
    unmount,
    showChat: async (tabId = '') => {
      rerender(tree(tabId, extra));
      await flush();
    },
  };
}

export const aui = () => live.current.client;
export const draftRow = () => live.current.row;
export const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
export const text = () => aui().composer.getState().text;
export const type = (value: string) => act(async () => aui().composer.setText(value));
export const send = async () => {
  await act(async () => live.current.submit());
  await flush();
};
export const region = (name: string) => within(screen.getByRole('region', { name }));
export const notices = (surface = 'main') => region(surface).queryAllByTestId('composer-unsent');
export const unsent = () => useUnsentMessages.getState().entries;
export const press = async (name: 'restore' | 'discard' | 'copy', index = 0) => {
  await act(async () => fireEvent.click(within(notices()[index]!).getByTestId(`composer-unsent-${name}`)));
  await flush();
};
const textOf = ({ prompt: blocks }: PromptRequest) =>
  blocks.map((block) => ('text' in block ? block.text : '')).join('');
export const prompts = () => prompt.mock.calls.map(([request]) => textOf(request as PromptRequest));
/** The request each prompt went out as. */
export const promptRequests = () => prompt.mock.calls.map(([request]) => request as PromptRequest);
export const switchTo = async (id: string) => {
  await act(async () => void (await aui().threads.switchToThread(id)));
  await flush();
};

export async function openDraft(): Promise<string> {
  await act(async () => {
    await aui().threads.switchToNewThread();
  });
  await flush();
  const id = aui().threads.getState().mainThreadId;
  act(() => setDraftConfig(id, SETUP));
  await flush();
  return id;
}

/** Puts one of everything a draft can hold in the composer. */
export async function fill(id: string) {
  act(() => {
    useComposerSegments.getState().append(id, { quote: 'first quote', liveText: 'opening' });
    useComposerSegments.getState().append(id, { quote: 'quoted', liveText: 'earlier', source: 'From the reply' });
    useDraftContent.getState().add(id, [
      { kind: 'code', filePath: '/p/a.ts', startLine: 1, endLine: 2, note: 'why', lineContent: 'const x' },
      { kind: 'capture', type: 'screenshot', imageDataUrl: 'data:image/png;base64,AAAA', note: 'sketch' },
    ]);
    useSessionReferences.getState().record(id, 'Prior', '/logs/prior.jsonl');
  });
  await act(async () => {
    await aui().composer.addAttachment({
      id: 'notes',
      type: 'document',
      name: 'notes.txt',
      contentType: 'text/plain',
      content: [{ type: 'text', text: 'data:text/plain;base64,YQ==' }],
    });
    aui().composer.setText('compare @Prior');
  });
}

export const contentOf = (id: string) => ({
  text: text(),
  composition: useComposerSegments.getState().byThread[id],
  items: draftItemsOf(id),
  references: Object.fromEntries(sessionReferencesFor(id)),
  files: aui()
    .composer.getState()
    .attachments.map(({ name }) => name),
});
export const EMPTY = {
  text: '',
  composition: { committed: [], liveQuote: null },
  items: [],
  references: {},
  files: [],
};

let created = 0;
let inserted = 0;
beforeEach(() => {
  vi.clearAllMocks();
  setActiveDaemon(LOCAL);
  useUnsentMessages.setState({ entries: [] });
  useHeldQueue.setState({ byChat: {} });
  useDraftContent.setState({ byThread: {} });
  useComposerSegments.setState({ byThread: {} });
  useSessionReferences.setState({ byThread: {} });
  for (const api of Object.values(chatsApi)) if (vi.isMockFunction(api)) api.mockReset().mockResolvedValue(undefined);
  vi.mocked(chatsApi.listChats).mockResolvedValue([]);
  vi.mocked(chatsApi.archiveChat).mockResolvedValue({ worktree: null });
  vi.mocked(chatsApi.getChatWorkflowRuns).mockResolvedValue([]);
  vi.mocked(chatsApi.getChat).mockImplementation(async (_port, id) => ({ id, projectId: 'p1' }) as Chat);
  vi.mocked(createAcpSession)
    .mockReset()
    .mockImplementation(async () => ({ id: `chat-${(created += 1)}` }) as Chat);
  vi.mocked(applySetupConfig).mockReset().mockResolvedValue(undefined);
  vi.mocked(uploadAttachments)
    .mockReset()
    .mockImplementation(async (_port, _chat, items) => items.map((_, i) => `up-${i}`));
  prompt.mockReset().mockImplementation(async () => ({ messageId: `message:0:top:${(inserted += 1)}` }));
});
afterEach(() => {
  chatControllerRegistry.disposeAll();
  cleanup();
});
