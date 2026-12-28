/** A send held by its image upload: the real composer keeps its draft and offers the bridge a Stop. */
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Alert } from 'react-native';
import { useComposerDrafts } from '../../../store/composer-drafts';
import { EmbeddedComposer } from './EmbeddedComposer';

const { request, getQueuedAttachment } = vi.hoisted(() => ({ request: vi.fn(), getQueuedAttachment: vi.fn() }));

vi.mock('../AllTasks', () => ({ AllTasks: () => null }));
vi.mock('../../../lib/shared-bots/directory', () => ({ useSharedDirectory: () => undefined }));
vi.mock('../../voice/useChatVoice', () => ({ useChatVoice: () => ({ send: () => false, expect() {} }) }));
vi.mock('react-native', async (original) => {
  const rn = await original<typeof import('react-native')>();
  return {
    ...rn,
    Alert: { alert: vi.fn() },
    Keyboard: { isVisible: () => false, addListener: () => ({ remove: () => undefined }), dismiss: () => undefined },
    KeyboardAvoidingView: rn.View,
  };
});
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
vi.mock('expo', () => ({ requireOptionalNativeModule: () => null, requireNativeModule: () => ({}) }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-file-system', () => ({}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', async (original) => {
  const icons = await original<Record<string, unknown>>();
  const extra = ['ArrowUp', 'Bot', 'Camera', 'ClipboardCheck', 'ClipboardList', 'FileText', 'Image', 'Lock'];
  const more = ['MessageSquare', 'Plus', 'Server', 'Shield', 'Square', 'Zap'];
  return { ...icons, ...Object.fromEntries([...extra, ...more].map((name) => [name, icons.default])) };
});
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../../lib/api', () => ({ getQueuedAttachment, ApiRequestError: class extends Error {} }));
vi.mock('../../../hooks/useContextPicker', () => ({
  useContextPicker: () => ({
    isOpen: false,
    items: [],
    expandSessionReferences: (text: string) => text,
    markReferences: () => () => {},
  }),
}));
vi.mock('../composer/useComposerConfig', () => ({
  useComposerConfig: () => ({ modelLabel: 'Sonnet', perm: { label: 'Interactive' }, planSupported: false }),
}));
vi.mock('../../../store/adapters', () => ({
  useAdaptersStore: (select: (state: object) => unknown) =>
    select({ adapters: [{ id: 'codex', capabilities: { steer: true } }] }),
}));
vi.mock('../../../store/projects', () => ({
  useProjectsStore: (select: (state: { projects: [] }) => unknown) => select({ projects: [] }),
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    failure: null,
    state: {
      chatId: 'chat-1',
      canSend: true,
      queueRows: [{ messageId: 'message-1', content: 'Look at this', attachmentIds: ['att-1'] }],
      heldRows: [],
      queuedCount: 1,
      running: true,
      stopping: false,
    },
  }),
}));

const image = { name: 'a.png', mediaType: 'image/png', data: 'aGVsbG8=' };

beforeEach(() => {
  useComposerDrafts.setState({ drafts: {}, sending: {} });
  request.mockReset();
  vi.mocked(Alert.alert).mockReset();
  getQueuedAttachment.mockResolvedValue(image);
});

/** The composer holds the copied text and image, and its send is out waiting on the bridge. */
async function pendingImageSend() {
  let answerSend!: (confirmed: boolean) => void;
  request.mockImplementation((_chatId: string, command: { type: string }) =>
    command.type === 'send' ? new Promise((resolve) => (answerSend = resolve)) : Promise.resolve(true),
  );
  const view = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId: 'codex' } as never} />);
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  await waitFor(() => expect(view.getByTestId('composer-thumbs-item-0')).toBeTruthy());
  fireEvent.click(view.getByRole('button', { name: 'Queue message' }));
  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'send',
    key: expect.any(String),
    text: 'Look at this',
    steer: undefined,
    images: [{ name: 'a.png', mediaType: 'image/png', base64: 'aGVsbG8=' }],
  });
  return { ...view, answerSend: (confirmed: boolean) => act(async () => answerSend(confirmed)) };
}

const draftKept = ({ getByTestId }: Awaited<ReturnType<typeof pendingImageSend>>) =>
  (getByTestId('composer-input') as HTMLTextAreaElement).value === 'Look at this' &&
  Boolean(getByTestId('composer-thumbs-item-0'));

it('offers Stop while the send uploads, reaches the bridge with it, and keeps the draft until the send is answered', async () => {
  const view = await pendingImageSend();

  expect(view.queryByRole('button', { name: 'Queue message' })).toBeNull();
  expect(view.queryByRole('button', { name: 'Steer' })).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Stop' }));

  expect(request).toHaveBeenLastCalledWith('chat-1', { type: 'stop' });
  expect(request.mock.calls.filter(([, command]) => command.type === 'send')).toHaveLength(1);
  expect(draftKept(view)).toBe(true);

  await view.answerSend(true);
  expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('');
  expect(view.queryByTestId('composer-thumbs-item-0')).toBeNull();
});

it('restores Queue and Steer with the draft intact when the pending send fails', async () => {
  const view = await pendingImageSend();
  fireEvent.click(view.getByRole('button', { name: 'Stop' }));

  await view.answerSend(false);

  expect(Alert.alert).toHaveBeenCalledExactlyOnceWith('Send failed', 'The transcript could not confirm the command.');
  expect(draftKept(view)).toBe(true);
  expect(view.getByRole('button', { name: 'Queue message' })).toHaveProperty('disabled', false);
  expect(view.getByRole('button', { name: 'Steer' })).toHaveProperty('disabled', false);
});

it('keeps Stop and refuses a queued edit while an ordinary send is out, and leaves no sent draft behind', async () => {
  const view = await pendingImageSend();
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  const edit = view.getByRole('button', { name: 'Edit queued message 1' });
  expect(edit).toHaveProperty('disabled', true);
  expect(view.getByText('Edit returns once your message is sent.')).toBeTruthy();
  fireEvent.click(edit);

  expect(view.queryByTestId('composer-cancel-edit')).toBeNull();
  expect(view.getByRole('button', { name: 'Stop' })).toBeTruthy();
  expect(draftKept(view)).toBe(true);

  await view.answerSend(true);
  expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('');
  expect(view.queryByTestId('composer-thumbs-item-0')).toBeNull();
  expect(view.queryByTestId('composer-cancel-edit')).toBeNull();
  expect(view.queryByText('Edit returns once your message is sent.')).toBeNull();

  fireEvent.click(view.getByRole('button', { name: 'Edit queued message 1' }));
  expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Look at this');
  fireEvent.click(view.getByTestId('composer-cancel-edit'));
  expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('');
  expect(view.queryByTestId('composer-thumbs-item-0')).toBeNull();
});

it('lands a Copy made during an ordinary send once that send is answered, without the sent draft', async () => {
  const view = await pendingImageSend();
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  await act(async () => undefined);
  expect(view.getByRole('button', { name: 'Stop' })).toBeTruthy();

  await view.answerSend(true);
  await waitFor(() => expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Look at this'));
  expect(view.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
});

it('lands every Copy made during an ordinary send, in the order picked, though the later image loads first', async () => {
  const view = await pendingImageSend();
  const first = Promise.withResolvers<typeof image>();
  const second = Promise.withResolvers<typeof image>();
  getQueuedAttachment.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  await act(async () => second.resolve({ ...image, name: 'second.png', data: 'c2Vjb25k' }));
  await act(async () => first.resolve({ ...image, name: 'first.png', data: 'Zmlyc3Q=' }));
  expect(view.getByRole('button', { name: 'Stop' })).toBeTruthy();
  expect(draftKept(view)).toBe(true);
  expect(view.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);

  await view.answerSend(true);
  await waitFor(() =>
    expect((view.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Look at this\n\nLook at this'),
  );
  request.mockClear();
  fireEvent.click(view.getByRole('button', { name: 'Queue message' }));
  expect(request.mock.calls[0]?.[1].images.map(({ name }: { name: string }) => name)).toEqual([
    'first.png',
    'second.png',
  ]);
});

const draftText = (view: Awaited<ReturnType<typeof pendingImageSend>>) =>
  (view.getByTestId('composer-input') as HTMLTextAreaElement).value;

it.each([
  { name: 'is sent', confirmed: true, kept: [], images: ['first.png', 'second.png'] },
  { name: 'fails', confirmed: false, kept: ['Look at this'], images: ['a.png', 'first.png', 'second.png'] },
])('holds late Copies out of a newer edit after the send $name, then lands them once', async (row) => {
  const view = await pendingImageSend();
  const first = Promise.withResolvers<typeof image>();
  getQueuedAttachment.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ...image, name: 'second.png' });
  for (let n = 0; n < 2; n++) {
    fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
    fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
    fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));
  }
  await view.answerSend(row.confirmed);
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Edit queued message 1' }));
  fireEvent.change(view.getByTestId('composer-input'), { target: { value: 'Look at this closely' } });
  await act(async () => first.resolve({ ...image, name: 'first.png' }));

  expect(view.getByTestId('composer-cancel-edit')).toBeTruthy();
  expect(draftText(view)).toBe('Look at this closely');
  expect(view.queryByTestId('composer-thumbs')).toBeNull();

  fireEvent.click(view.getByTestId('composer-cancel-edit'));
  await waitFor(() => expect(draftText(view)).toBe([...row.kept, 'Look at this', 'Look at this'].join('\n\n')));
  request.mockClear().mockResolvedValue(true);
  fireEvent.click(view.getByRole('button', { name: 'Queue message' }));
  expect(request.mock.calls[0]?.[1].images.map(({ name }: { name: string }) => name)).toEqual(row.images);
});

it('ends an open edit when Copy is picked and lands the copy on the restored draft once it loads', async () => {
  const view = await pendingImageSend();
  await view.answerSend(true);
  const loaded = Promise.withResolvers<typeof image>();
  getQueuedAttachment.mockReturnValueOnce(loaded.promise);
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Edit queued message 1' }));
  fireEvent.change(view.getByTestId('composer-input'), { target: { value: 'Look at this closely' } });
  fireEvent.click(view.getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(view.getByRole('button', { name: /^Queued message 1,/ }));
  fireEvent.click(view.getByRole('button', { name: 'Copy queued message 1 to composer' }));

  expect(view.queryByTestId('composer-cancel-edit')).toBeNull();
  expect(draftText(view)).toBe('');
  await act(async () => loaded.resolve(image));
  expect(draftText(view)).toBe('Look at this');
  expect(view.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
});
