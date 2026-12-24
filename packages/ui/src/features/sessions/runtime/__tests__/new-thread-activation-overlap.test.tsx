// @vitest-environment jsdom
/**
 * todo #375, on the real assistant-ui thread list and session router: while `switchToNewThread()` waits for its
 * thread to attach, a list reload let the router adopt the saved session and cancel the New into a toast. The one
 * controlled seam is the library's thread attachment, held open so the test can act inside that window.
 */
import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useAui,
  useExternalStoreRuntime,
  useRemoteThreadListRuntime,
  type AssistantClient,
  type RemoteThreadListAdapter,
  type ThreadMessage,
} from '@assistant-ui/react';
import { RemoteThreadListHookInstanceManager } from '@assistant-ui/core/react';
import { DaemonPortProvider } from '../daemon-port-context';
import { openNewThreadDraft } from '../../new-thread/open-new-thread-draft';
import { useSessionListRouter } from '../../ws/use-session-list-router';

vi.mock('../../../../lib/daemon/ws-client', () => ({
  daemonWs: { connected: true, onEvent: () => () => {}, subscribeConnection: () => () => {} },
}));
vi.mock('../../../../lib/host', () => ({ getHost: () => ({ notify: async () => {} }) }));

let client: AssistantClient;
const threads = () => client.threads.getState();

function mount(saved: object[]) {
  const adapter = {
    list: async () => ({ threads: saved }),
    fetch: async () => saved[0],
    initialize: async () => ({ remoteId: 'chat-1', externalId: undefined }),
    generateTitle: async () => new ReadableStream(),
  } as unknown as RemoteThreadListAdapter;
  const useThreadRuntime = () =>
    useExternalStoreRuntime<ThreadMessage>({ isRunning: false, messages: [], onNew: async () => {} });
  const Router = () => {
    client = useAui();
    useSessionListRouter();
    return null;
  };
  const Root = () => (
    <AssistantRuntimeProvider runtime={useRemoteThreadListRuntime({ runtimeHook: useThreadRuntime, adapter })}>
      <DaemonPortProvider port={1}>
        <Router />
      </DaemonPortProvider>
    </AssistantRuntimeProvider>
  );
  return render(<Root />);
}

const flush = (ms = 0) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

it('New activates although the list reloads and its thread takes over a second to attach', async () => {
  const saved: object[] = [];
  mount(saved);
  await waitFor(() => expect(threads().mainThreadId).toBeTruthy());
  const committed = threads().mainThreadId;
  await act(async () => void (await client.threads.item('main').initialize()));
  await flush();
  expect(client.threads.item('main').getState().remoteId).toBe('chat-1');
  expect(threads().mainThreadId).toBe(committed);
  const custom = { projectId: 'proj-a', updatedAt: 1000 };
  saved.push({ status: 'regular', remoteId: 'chat-1', title: 'Committed', custom });

  // The real attach still runs; only its caller waits.
  let attach!: () => void;
  const held = new Promise<void>((resolve) => (attach = resolve));
  const start = RemoteThreadListHookInstanceManager.prototype.startThreadRuntime;
  vi.spyOn(RemoteThreadListHookInstanceManager.prototype, 'startThreadRuntime').mockImplementation(async function (
    this: RemoteThreadListHookInstanceManager,
    id,
  ) {
    const attached = start.call(this, id);
    if (id !== committed && id.startsWith('__LOCALID_')) await held;
    return attached;
  });

  const mfToastError = vi.fn();
  const initializeDraft = vi.fn(async () => ({}));
  const opening = openNewThreadDraft(
    { projectId: 'proj-a' },
    {
      showProject: vi.fn(),
      runtimeThreads: client.threads,
      setReturnTarget: vi.fn(),
      resetNewThreadDraft: vi.fn(),
      initializeDraft,
      setText: vi.fn(),
      mfToastError,
    },
  );
  await flush();
  await act(async () => void (await client.threads.reload()));
  await flush();
  expect(threads().mainThreadId).toBe(committed);

  // Longer than the wait for an attached thread to become active.
  await flush(1500);
  await act(async () => attach());
  // Outside `act`, which would hold back the render the activation poll waits for.
  await opening;
  expect(mfToastError).not.toHaveBeenCalled();
  expect(threads().mainThreadId).toMatch(/^__LOCALID_/);
  expect(threads().mainThreadId).not.toBe(committed);
  expect(initializeDraft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ localId: threads().mainThreadId }));
}, 10_000);
