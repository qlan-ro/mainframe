/** A message that did not go in stays above the field of its session, whole, until the person sends, edits or removes it. */
import {
  aui,
  flush,
  mount,
  notices,
  openDraft,
  prompt,
  promptRequests,
  prompts,
  refusal,
  region,
  send,
  switchTo,
  text,
  toast,
  type,
} from './sessions-runtime-fixture';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { CmEditorWithComments } from '@/features/editor/inline-comments/CmEditorWithComments';
import { getAttachment, uploadAttachments } from '@/lib/api/attachments';
import { listChats } from '@/lib/api/chats';
import { makeChat } from '@/features/chat/controller/__tests__/acp-test-kit';
import { chatControllerRegistry } from '../chat-controller-registry';
const upload = vi.mocked(uploadAttachments);
const PLAN = new File(['a'], 'plan.txt', { type: 'text/plain' });
const press = async (surface: string, action: string) => {
  await act(async () => fireEvent.click(within(notices(surface)[0]!).getByTestId(`composer-unsent-${action}`)));
  await flush();
};
const attachmentIds = (at: number) => {
  const { attachmentIds: ids } = (promptRequests()[at]!._meta?.['_mainframe.dev'] ?? {}) as {
    attachmentIds?: string[];
  };
  return ids;
};
const chatIdOf = (threadId: string) => chatControllerRegistry.get(threadId)!.getDaemonId();
/** What the idle offload does with a session nobody looks at. */
const offload = (chatId: string) => act(() => chatControllerRegistry.dispose(chatId));

async function openChat() {
  const view = mount();
  const id = await openDraft();
  await type('hello');
  await send();
  return { ...view, id, chatId: chatIdOf(id) };
}

/** Types, attaches and sends in a surface's own composer. */
async function sendIn(surface: string, { text = '', files = [] as File[] }) {
  const field = region(surface).getByTestId('chat-composer-input');
  if (text) fireEvent.change(field, { target: { value: text } });
  if (files.length) {
    await act(async () =>
      fireEvent.paste(field, { clipboardData: { files, items: [], types: ['Files'], getData: () => '' } }),
    );
    await waitFor(() => expect(region(surface).getAllByText(/plan/)[0]).toBeVisible());
    await flush();
  }
  await act(async () => fireEvent.click(region(surface).getByTestId(/^chat-composer-send(-running)?$/)));
  await flush();
}

it.each(['tab', 'side chat'])('sends the file again from the %s when its upload failed', async (surface) => {
  const { showChat, chatId } = await openChat();
  await openDraft();
  await showChat(chatId);
  upload.mockReset().mockRejectedValueOnce(new Error('The worker is offline.')).mockResolvedValue(['up-plan']);
  await sendIn(surface, { files: [PLAN] });
  expect(notices(surface)).toHaveLength(1);
  expect(prompts()).toEqual(['hello']);

  await press(surface, 'retry');
  expect(upload).toHaveBeenLastCalledWith(expect.anything(), expect.any(String), [
    expect.objectContaining({ name: 'plan.txt', data: 'YQ==' }),
  ]);
  expect(attachmentIds(1)).toEqual(['up-plan']);
  expect(notices(surface)).toEqual([]);
});

it('keeps a failed message through the offload of its session, and sends it from there', async () => {
  const { showChat, chatId } = await openChat();
  await openDraft();
  await showChat(chatId);
  prompt.mockRejectedValueOnce(refusal('No'));
  await sendIn('tab', { text: 'ship it' });
  await showChat('');
  offload(chatId);

  await showChat(chatId);
  expect(notices('tab')[0]).toHaveTextContent('ship it');
  await press('tab', 'retry');
  const [, first, retried] = promptRequests();
  expect(prompts()).toEqual(['hello', 'ship it', 'ship it']);
  expect(retried!.idempotencyKey).toBe(first!.idempotencyKey);
  expect(notices('tab')).toEqual([]);
});

const SOURCE = 'const a = 1;\nconst b = 2;\n';
const EDITOR = (
  <CmEditorWithComments
    value={SOURCE}
    path="src/a.ts"
    filePath="src/a.ts"
    language="typescript"
    readOnly={false}
    onChange={() => {}}
  />
);
const comments = () => screen.queryAllByTestId(/^editor-note-row-/).map((row) => row.textContent);
function comment(line: number, words: string) {
  fireEvent.click(document.querySelectorAll('.cm-comment-gutter-add')[line - 1]!);
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: words } });
  fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
}
/** The comment is on its line again, and in the message with the text its line is found in. */
function expectCommentBack(threadId: string) {
  expect(comments()).toEqual([expect.stringContaining('Use let here')]);
  expect(draftItemsOf(threadId)).toMatchObject([
    { startLine: 2, note: 'Use let here', anchor: { source: SOURCE, startLine: 2, endLine: 2 } },
  ]);
}

it.each<[string, () => Promise<unknown>, string]>([
  [
    'a message of only comments',
    async () => {
      comment(2, 'Use let here');
      await send();
    },
    'Use let here',
  ],
  [
    '/compact from the context card',
    async () => act(async () => aui().thread.append({ role: 'user', content: [{ type: 'text', text: '/compact' }] })),
    '/compact',
  ],
])('shows %s that was refused above the field, also after its session was offloaded', async (_what, go, words) => {
  mount(EDITOR);
  const id = await openDraft();
  await type('hello');
  await send();
  prompt.mockRejectedValueOnce(refusal('No'));
  await go();
  await flush();
  expect(notices()[0]).toHaveTextContent(words);
  offload(chatIdOf(id));
  expect(notices()[0]).toHaveTextContent(words);
  await press('main', 'discard');
  expect(notices()).toEqual([]);
});

it('takes a comment off its line only for a message that is kept, and Edit puts it back there', async () => {
  mount(EDITOR);
  const id = await openDraft();
  await type('hello');
  await send();
  comment(2, 'Use let here');
  toast.success.mockClear();
  prompt.mockRejectedValueOnce(refusal('No'));
  await send();
  expect(comments()).toEqual([]);
  expect(notices()).toHaveLength(1);
  expect(toast.success).not.toHaveBeenCalled();

  offload(chatIdOf(id));
  await press('main', 'restore');
  expect(notices()).toEqual([]);
  expectCommentBack(id);
  await send();
  expect(prompts()[2]).toContain('At line 2:');
  expect(comments()).toEqual([]);
});

/** Ends the app and starts it again on what it wrote down. */
async function restart(chatId: string, extra?: ReactNode) {
  act(() => void window.dispatchEvent(new Event('pagehide')));
  const stored = localStorage.getItem('mf:unsent')!;
  cleanup();
  chatControllerRegistry.disposeAll();
  useUnsentMessages.setState({ entries: [] });
  localStorage.setItem('mf:unsent', stored);
  await useUnsentMessages.persist.rehydrate();
  vi.mocked(listChats).mockResolvedValue([makeChat({ id: chatId, projectId: 'p1', title: 'Chat' })]);
  const { showChat } = mount(extra);
  await openDraft();
  await showChat(chatId);
}

it('is still there after a restart, and Edit brings its text and uploaded file back', async () => {
  const { showChat, chatId } = await openChat();
  await openDraft();
  await showChat(chatId);
  upload.mockReset().mockResolvedValue(['up-plan']);
  prompt.mockRejectedValueOnce(refusal('No'));
  await sendIn('tab', { text: 'ship it', files: [PLAN] });

  await restart(chatId);
  expect(notices('tab')[0]).toHaveTextContent('ship it');
  vi.mocked(getAttachment).mockResolvedValue({ name: 'plan.txt', data: 'YQ==', mediaType: 'text/plain' } as never);
  await press('tab', 'restore');
  expect(region('tab').getByTestId('chat-composer-input')).toHaveValue('ship it');
  await waitFor(() => expect(region('tab').getAllByText(/plan/)[0]).toBeVisible());
  expect(screen.queryByTestId('composer-unsent')).toBeNull();
});

it.each<[string, File[]]>([
  ['alone', []],
  ['beside a file the daemon has', [PLAN]],
])('puts a comment back on its line after a restart, %s', async (_what, files) => {
  mount(EDITOR);
  const chatId = await openDraft().then(async (id) => {
    await type('hello');
    await send();
    return chatIdOf(id);
  });
  comment(2, 'Use let here');
  await type('ship it');
  for (const file of files) await act(async () => aui().composer.addAttachment(file));
  prompt.mockRejectedValueOnce(refusal('No'));
  await send();
  expect(notices()).toHaveLength(1);

  await restart(chatId, EDITOR);
  await switchTo(chatId);
  expect(comments()).toEqual([]);
  vi.mocked(getAttachment).mockResolvedValue({ name: 'plan.txt', data: 'YQ==', mediaType: 'text/plain' } as never);
  await press('main', 'restore');
  expectCommentBack(chatId);
  expect(text()).toBe('ship it');
  expect(
    aui()
      .composer.getState()
      .attachments.map(({ name }) => name),
  ).toEqual(files.map(({ name }) => name));
});

it('names the file a restart lost, and offers its text to edit but not to send without it', async () => {
  const { showChat, chatId } = await openChat();
  await openDraft();
  await showChat(chatId);
  upload.mockReset().mockRejectedValueOnce(new Error('The worker is offline.'));
  await sendIn('tab', { text: 'see the plan', files: [PLAN] });

  await restart(chatId);
  const [row] = notices('tab');
  expect(row).toHaveTextContent('plan.txt was not uploaded before Mainframe closed.');
  expect(within(row!).queryByTestId('composer-unsent-retry')).toBeNull();
  await press('tab', 'restore');
  expect(region('tab').getByTestId('chat-composer-input')).toHaveValue('see the plan');
});

it('says a message that was on its way when the app closed may have been sent', async () => {
  const { showChat, chatId } = await openChat();
  await openDraft();
  await showChat(chatId);
  prompt.mockReturnValueOnce(new Promise(() => {}));
  await sendIn('tab', { text: 'ship it' });
  await restart(chatId);
  expect(notices('tab')[0]).toHaveTextContent('Your message may not have been sent.');
});
