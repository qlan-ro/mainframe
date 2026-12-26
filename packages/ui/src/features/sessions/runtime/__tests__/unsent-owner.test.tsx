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
  type,
} from './sessions-runtime-fixture';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { useSendReview } from '@/features/editor/inline-comments/use-send-review';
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

let review: ReturnType<typeof useSendReview>;
function Reviewer() {
  review = useSendReview();
  return null;
}

it.each<[string, () => Promise<unknown>, string]>([
  [
    'a review from the editor',
    async () => {
      const items = [{ startLine: 1, endLine: 1, lineContent: 'const x', comment: 'Use let here' }];
      expect(await review([{ filePath: 'src/a.ts', items }])).toBe('held');
    },
    'Use let here',
  ],
  [
    '/compact from the context card',
    async () => aui().thread.append({ role: 'user', content: [{ type: 'text', text: '/compact' }] }),
    '/compact',
  ],
])('shows %s that was refused above the field, also after its session was offloaded', async (_what, go, words) => {
  mount(<Reviewer />);
  const id = await openDraft();
  await type('hello');
  await send();
  prompt.mockRejectedValueOnce(refusal('No'));
  await act(async () => void (await go()));
  await flush();
  expect(notices()[0]).toHaveTextContent(words);
  offload(chatIdOf(id));
  expect(notices()[0]).toHaveTextContent(words);
  await press('main', 'discard');
  expect(notices()).toEqual([]);
});

/** Ends the app and starts it again on what it wrote down. */
async function restart(chatId: string) {
  act(() => void window.dispatchEvent(new Event('pagehide')));
  const stored = localStorage.getItem('mf:unsent')!;
  cleanup();
  chatControllerRegistry.disposeAll();
  useUnsentMessages.setState({ entries: [] });
  localStorage.setItem('mf:unsent', stored);
  await useUnsentMessages.persist.rehydrate();
  vi.mocked(listChats).mockResolvedValue([makeChat({ id: chatId, projectId: 'p1', title: 'Chat' })]);
  const { showChat } = mount();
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
