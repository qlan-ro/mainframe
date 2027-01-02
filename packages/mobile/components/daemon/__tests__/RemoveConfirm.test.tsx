import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Alert } from 'react-native';

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, Alert: { alert: vi.fn() } };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../../lib/switch-server', () => ({ removeWorker: vi.fn().mockResolvedValue(true) }));

import { removeWorker } from '../../../lib/switch-server';
import {
  composerDraftKey,
  keepSendCopy,
  startSend,
  updateDraft,
  useComposerDrafts,
} from '../../../store/composer-drafts';
import { startEdit, updateContent } from '../../../store/open-edits';
import { confirmRemoveServer } from '../RemoveConfirm';

const SERVER = { id: 's1', label: 'Studio', host: 'https://studio.mainframe.dev', pairedAt: 0 };

describe('confirmRemoveServer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _msg, buttons) => {
      const remove = buttons?.find((b) => b.text === 'Remove');
      remove?.onPress?.();
    });
  });

  it('shows a native alert naming the server and removes it on confirm', async () => {
    const onRemoved = vi.fn();
    confirmRemoveServer(SERVER, onRemoved);

    expect(Alert.alert).toHaveBeenCalledWith(
      'Remove worker?',
      expect.stringMatching(/^Studio\n.*The worker keeps running/s),
      expect.any(Array),
    );
    expect(removeWorker).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => expect(onRemoved).toHaveBeenCalledExactlyOnceWith(true));
  });

  it.each([
    ['text', (key: string) => updateDraft(key, () => ({ text: 'Hello', images: [] }))],
    [
      'a photo',
      (key: string) =>
        updateDraft(key, () => ({
          text: '',
          images: [{ uri: 'file:///fern.png', base64: 'ZmVybg==', mediaType: 'image/png', name: 'fern.png' }],
        })),
    ],
    [
      'an unsaved edit',
      (key: string) => {
        startEdit(key, { messageId: 'm', content: 'Hello' });
        updateContent(key, (content) => ({ ...content, text: 'Hello there' }));
      },
    ],
    ['a pending send', (key: string) => startSend(key, { text: 'Hello', images: [] }, 'Hello')],
    [
      'a refused message',
      (key: string) => keepSendCopy(key, { text: 'Hello', images: [] }, { id: 'a', key: 'a', state: 'refused' }),
    ],
  ] as const)('warns only for the worker with %s', (_, write) => {
    write(composerDraftKey(SERVER.id, 'chat'));
    confirmRemoveServer({ ...SERVER, id: 's2' });
    confirmRemoveServer(SERVER);
    const alerts = vi.mocked(Alert.alert).mock.calls;
    expect(alerts[0]![1]).not.toMatch(/unsent/i);
    expect(alerts[1]![1]).toMatch(/delete.*unsent messages/i);
  });

  it('does not warn about a message already queued on the worker', () => {
    const key = composerDraftKey(SERVER.id, 'chat');
    keepSendCopy(key, { text: 'Hello', images: [] }, { id: 'a', key: 'a', state: 'queued' });
    confirmRemoveServer(SERVER);
    expect(vi.mocked(Alert.alert).mock.calls[0]![1]).not.toMatch(/unsent/i);
  });

  it('offers another attempt when this phone cannot forget a worker', async () => {
    vi.mocked(removeWorker).mockRejectedValueOnce(new Error('OSStatus -50'));
    const done = vi.fn();
    confirmRemoveServer(SERVER, done);
    await vi.waitFor(() => expect(Alert.alert).toHaveBeenCalledTimes(2));
    const [title, reason, buttons] = vi.mocked(Alert.alert).mock.calls[1]!;
    expect(title).toContain('remove');
    expect(reason).toContain('Studio');
    expect(reason).not.toContain('OSStatus');
    buttons?.find((b) => b.text === 'Try again')?.onPress?.();
    await vi.waitFor(() => expect(done).toHaveBeenCalledExactlyOnceWith(true));
  });

  it('does not remove the server when Cancel is pressed', () => {
    vi.spyOn(Alert, 'alert').mockImplementation(() => {
      /* simulate Cancel: no button pressed */
    });
    confirmRemoveServer(SERVER);
    expect(removeWorker).not.toHaveBeenCalled();
  });
});
