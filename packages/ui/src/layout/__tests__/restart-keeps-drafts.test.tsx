/** A message being written when Restart is pressed: in its message box once afterwards, whatever the restart does. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

vi.mock('@/features/chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({
    port: 4200,
    queued: {},
    state: { chatId: 'chat', loadState: { type: 'ready' }, interactions: { queued: {} } },
  }),
}));
vi.mock('@/lib/api/chats', () => ({}));

const threads = [{ id: 'chat', status: 'regular' as const }];
const WORKSPACE = { id: 'workspace:aB01', kind: 'remote' as const, label: 'Studio', baseUrl: 'https://w.example' };

let box: ReturnType<typeof useAui>['composer'];
function Box() {
  box = useAui().composer;
  const { text, attachments } = useAuiState((s) => s.composer);
  return (
    <>
      <output data-testid="text">{text}</output>
      <output data-testid="files">{attachments.map(({ name }) => name).join(', ')}</output>
    </>
  );
}

/** A window has its own copy of the app's modules. Only local storage is shared. */
async function loadWindow(worker?: typeof WORKSPACE) {
  vi.resetModules();
  const { setActiveDaemon, getActiveDaemon } = await import('@/lib/daemon/active-daemon');
  if (worker) setActiveDaemon({ ...worker, token: 't' });
  const { useWorkerSessions } = await import('@/features/sessions/runtime/worker-sessions');
  const items = [{ id: 'chat', custom: { temporary: false } } as SessionItem];
  const list = { online: true, items, projects: [], bots: {} };
  useWorkerSessions.setState({ workers: { [getActiveDaemon().id]: list } });
  const { useAppUpdate } = await import('@/store/app-update');
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  const { openOutbox } = await import('@/features/chat/outbox/outbox');
  await openOutbox();
  return {
    ...(await import('@/features/chat/composer/attachment-adapter')),
    ...(await import('@/features/chat/runtime/use-composer-draft')),
    ...(await import('@/features/chat/composer/queue/QueuedRows')),
    ...(await import('@/features/cloud/account')),
    ...(await import('@/components/ui/tooltip')),
    ...(await import('@/lib/host')),
    ...(await import('../UpdateButton')),
  };
}

async function openWindow(worker?: typeof WORKSPACE) {
  const app = await loadWindow(worker);
  const attachments = app.createAttachmentAdapter();
  function App() {
    const runtime = useExternalStoreRuntime<ThreadMessage>({
      messages: [],
      onNew: async () => {},
      adapters: { attachments, threadList: { threadId: 'chat', threads } },
    });
    app.useComposerDraft(runtime, { threadId: 'chat', ownsComposer: true, shownInTab: false });
    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <app.TooltipProvider>
          <Box />
          <app.QueuedRows />
          <app.UpdateButton />
        </app.TooltipProvider>
      </AssistantRuntimeProvider>
    );
  }
  render(<App />);
  return app;
}
type OpenWindow = Awaited<ReturnType<typeof openWindow>>;

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
const inBox = () => ({ text: screen.getByTestId('text').textContent, files: screen.getByTestId('files').textContent });
/** The names of files the restart took. */
const missing = () => screen.queryByTestId('composer-unsent-reason')?.textContent ?? '';
const onDisk = () => Array.from(localStorage, (_, i) => localStorage.getItem(localStorage.key(i)!)).join();
const nothing = { text: '', files: '' };
const written = { text: 'half a message', files: 'notes.txt' };
const after = { text: written.text, files: '' };
const write = () =>
  act(async () => {
    box.setText(written.text);
    await box.addAttachment(new File(['abc'], written.files, { type: 'text/plain' }));
  });

/** The daemon takes a moment to say no. */
const refused = () =>
  new Promise<void>((_, reject) => setTimeout(() => reject(new Error('Running sessions changed')), 50));
const accepted = async () => {};
async function restart({ getHost }: OpenWindow, install: () => Promise<void>) {
  const asked = vi.spyOn(getHost().updates, 'install').mockImplementation(install);
  fireEvent.pointerDown(await screen.findByTestId('title-bar-update'), { button: 0 });
  await waitFor(() => expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent(/Restart$/));
  fireEvent.click(screen.getByTestId('title-bar-update-app'));
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await settle();
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('keeps the message box through a refused restart, and after the app closes without one', async () => {
  const app = await openWindow();
  await write();
  await restart(app, refused);
  expect(inBox()).toEqual(written);
  await settle();
  cleanup();
  await openWindow();
  await waitFor(() => expect(inBox()).toEqual(after));
  expect(missing()).toContain(written.files);
});

it('puts the text back once in the window that opens after the restart, and names the files it lost', async () => {
  const app = await openWindow();
  await write();
  await restart(app, accepted);
  expect(inBox()).toEqual(written);
  cleanup();
  await openWindow();
  await waitFor(() => expect(inBox()).toEqual(after));
  await settle();
  expect(inBox()).toEqual(after);
  expect(missing()).toContain(written.files);
});

it.each([
  ['removes', 'a project worker', false, WORKSPACE],
  ['keeps', 'the person’s own worker', true, undefined],
])('%s the copy a restart left of what was written on %s, on signing out', async (_does, _where, kept, worker) => {
  const app = await openWindow(worker);
  await write();
  await restart(app, accepted);
  await act(() => app.signOutOfCloud());
  cleanup();
  expect([onDisk().includes(written.text), onDisk().includes(written.files)]).toEqual([kept, kept]);
  await openWindow(worker);
  await settle();
  expect(inBox()).toEqual(kept ? after : nothing);
  expect(missing().includes(written.files)).toBe(kept);
});

it('brings the last keystrokes back once when the app quits before they were saved', async () => {
  await openWindow();
  await act(async () => box.setText('half a'));
  await waitFor(() => expect(onDisk()).toContain('half a'));
  await act(async () => box.setText(written.text));
  // A quit hides the window and then ends the app. The page never gets `pagehide`.
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  const stored = Array.from(localStorage, (_, i) => localStorage.key(i)!).map(
    (key) => [key, localStorage.getItem(key)!] as const,
  );
  cleanup();
  localStorage.clear();
  for (const [key, value] of stored) localStorage.setItem(key, value);
  await openWindow();
  await waitFor(() => expect(inBox()).toEqual(after));
  await settle();
  expect(inBox()).toEqual(after);
  expect(screen.queryByTestId('composer-unsent')).toBeNull();
});
