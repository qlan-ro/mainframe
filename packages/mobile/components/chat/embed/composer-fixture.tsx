import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import type { ComponentProps } from 'react';
import { beforeEach, expect, vi } from 'vitest';
import type { ComposerToolbar } from '../composer/ComposerToolbar';
import type { AttachmentSheet } from '../AttachmentSheet';
import { useComposerDrafts } from '../../../store/composer-drafts';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import { useServersStore } from '../../../store/servers';

const { request, rows, voice, gate, tellUploads, uploadPicture } = vi.hoisted(() => ({
  tellUploads: vi.fn(),
  uploadPicture: vi.fn(),
  gate: { pending: false },
  voice: { panel: null as React.ReactNode, send: vi.fn((_text: string) => false), expect: vi.fn() },
  request: vi.fn(),
  rows: [
    { messageId: 'queued-1', content: 'Water the ferns' },
    { messageId: 'queued-2', content: 'Repot the basil' },
  ],
}));

vi.mock('../../../lib/upload-picture', () => ({ uploadPicture }));
vi.mock('../AllTasks', () => ({ AllTasks: () => null }));
vi.mock('../../../lib/shared-bots/directory', () => ({ useSharedDirectory: () => undefined }));
vi.mock('../../voice/useChatVoice', () => ({ useChatVoice: () => voice }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => ({
    canceled: false,
    assets: [{ uri: 'file:///fern.jpg', base64: 'ZmVybg==', mimeType: 'image/jpeg', fileName: 'fern.jpg' }],
  }),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ deleteItemAsync: async () => {} }));
const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
  },
}));
vi.mock('../composer/pasted-images', () => ({ imagesFromPaste: async () => [] }));
vi.mock('../../../lib/api', async () => ({
  ApiRequestError: (await import('@qlan-ro/mainframe-client-core/api/http')).ApiRequestError,
  resolveSessionTranscripts: async (ids: string[]) =>
    ids.map((chatId) => ({ chatId, state: 'resolved', path: `/t/${chatId}.jsonl` })),
}));
vi.mock('../../../store/adapters', () => ({
  useAdaptersStore: (select: (state: { adapters: [] }) => unknown) => select({ adapters: [] }),
}));
vi.mock('../composer/useComposerConfig', () => ({ useComposerConfig: () => ({}) }));
vi.mock('../composer/ComposerSheets', () => ({ ComposerSheets: () => null }));
vi.mock('../composer/PasteInputWrapper', () => ({
  PasteInputWrapper: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../AttachmentSheet', () => ({
  AttachmentSheet: ({ visible, onPickPhoto }: ComponentProps<typeof AttachmentSheet>) =>
    visible ? (
      <button type="button" onClick={onPickPhoto}>
        Photo library
      </button>
    ) : null,
}));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../composer/ComposerToolbar', () => ({
  ComposerToolbar: ({ onSend, onAttach, isEditing }: ComponentProps<typeof ComposerToolbar>) => (
    <>
      <button type="button" onClick={onAttach}>
        Attach
      </button>
      <button type="button" onClick={onSend}>
        {isEditing ? 'Save edit' : 'Send'}
      </button>
    </>
  ),
}));
vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    tellUploads,
    failure: null,
    state: {
      gatePending: gate.pending,
      chatId: 'garden',
      canSend: true,
      queueRows: rows,
      heldRows: [],
      queuedCount: rows.length,
      running: true,
    },
  }),
}));

beforeEach(() => {
  voice.panel = null;
  gate.pending = false;
  request.mockReset().mockResolvedValue(true);
  tellUploads.mockReset();
  uploadPicture.mockReset().mockRejectedValue(new Error('offline'));
  voice.send.mockReset().mockReturnValue(false);
  voice.expect.mockReset();
  useComposerQuoteStore.setState({ quote: null });
  useComposerDrafts.setState(useComposerDrafts.getInitialState(), true);
  useServersStore.setState({ servers: ['north', 'south'].map(worker), activeId: 'north' });
  vi.spyOn(Alert, 'alert').mockReset();
});

const worker = (id: string) => ({ id, label: id, host: `https://${id}.example`, pairedAt: 1 });

export { request, voice, gate, tellUploads, uploadPicture };
export const savedStorage = disk;
export const draftField = () => screen.getByTestId('composer-input');
export const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
export const editRow = (n: number) => {
  click('Show queued messages');
  click(`Edit queued message ${n}`);
};

export function deferBridge() {
  let settle!: (outcome: () => boolean) => void;
  request.mockImplementationOnce(
    () =>
      new Promise<boolean>(
        (resolve, reject) =>
          (settle = (outcome) => {
            try {
              resolve(outcome());
            } catch (error) {
              reject(error);
            }
          }),
      ),
  );
  return (outcome: () => boolean) => act(async () => settle(outcome));
}

export async function attachPhoto(sheetOpens = () => {}) {
  click('Attach');
  act(sheetOpens);
  click('Photo library');
  await waitFor(() => expect(screen.getByTestId('composer-thumbs')).toBeTruthy());
}
