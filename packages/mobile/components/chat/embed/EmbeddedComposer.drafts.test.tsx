import { BotThread } from '../../bots/BotThread';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert } from 'react-native';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ComposerToolbar } from '../composer/ComposerToolbar';
import type { AttachmentSheet } from '../AttachmentSheet';
import { ApiRequestError } from '../../../lib/api';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import { Composer } from '../Composer';
import { KeyboardDock } from '../KeyboardDock';
import { EmbeddedComposer } from './EmbeddedComposer';

const { request, rows } = vi.hoisted(() => ({
  request: vi.fn(),
  rows: [
    { messageId: 'queued-1', content: 'Water the ferns' },
    { messageId: 'queued-2', content: 'Repot the basil' },
  ],
}));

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
vi.mock('../composer/pasted-images', () => ({ imagesFromPaste: async () => [] }));
vi.mock('../../../lib/api', async () => ({
  ApiRequestError: (await import('@qlan-ro/mainframe-client-core/api/http')).ApiRequestError,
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
    failure: null,
    state: { chatId: 'garden', canSend: true, queueRows: rows, queuedCount: rows.length, running: true },
  }),
}));

beforeEach(() => {
  request.mockReset().mockResolvedValue(true);
  useComposerQuoteStore.setState({ quote: null });
  vi.spyOn(Alert, 'alert').mockReset();
});

const draftField = () => screen.getByTestId('composer-input');
const avoiding = (container: HTMLElement) => container.querySelectorAll('[data-keyboard-avoiding="padding"]');

it.each([
  { name: 'inside the chat dock', ui: () => <KeyboardDock>{<EmbeddedComposer chatId="garden" />}</KeyboardDock> },
  { name: 'on its own', ui: () => <Composer chatId="garden" onSend={() => {}} /> },
])('lifts the composer above the keyboard exactly once $name', ({ ui }) => {
  const { container } = render(ui());
  expect(avoiding(container)).toHaveLength(1);
  expect(avoiding(container)[0]).toContainElement(draftField());
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const editRow = (n: number) => {
  click('Show queued messages');
  click(`Edit queued message ${n}`);
};

async function writeDraft() {
  render(<EmbeddedComposer chatId="garden" />);
  fireEvent.change(draftField(), { target: { value: 'Half-written note' } });
  act(() => useComposerQuoteStore.getState().setQuote('The frost came early'));
  click('Attach');
  click('Photo library');
  await waitFor(() => expect(screen.getByTestId('composer-thumbs')).toBeTruthy());
}

function expectDraft(text: string) {
  expect(screen.queryByTestId('composer-cancel-edit')).toBeNull();
  expect(draftField()).toHaveValue(text);
  expect(screen.getByTestId('composer-quote-pill').textContent).toContain('The frost came early');
  expect(screen.getAllByTestId(/^composer-thumbs-item-/)).toHaveLength(1);
}

it('sets the draft, its quote and its image aside while a queued message is edited', async () => {
  await writeDraft();
  editRow(2);
  expect(draftField()).toHaveValue('Repot the basil');
  expect(screen.queryByTestId('composer-quote-pill')).toBeNull();
  expect(screen.queryByTestId('composer-thumbs')).toBeNull();
});

it.each([
  { name: 'cancelling', end: () => fireEvent.click(screen.getByTestId('composer-cancel-edit')) },
  { name: 'saving', end: () => click('Save edit') },
  {
    name: 'removing the edited message',
    end: () => {
      click('Show queued messages');
      click('Remove queued message 2');
    },
  },
  {
    name: 'switching to another message and cancelling',
    end: () => {
      editRow(1);
      expect(draftField()).toHaveValue('Water the ferns');
      fireEvent.click(screen.getByTestId('composer-cancel-edit'));
    },
  },
])('gives the draft back after $name', async ({ end }) => {
  await writeDraft();
  editRow(2);
  fireEvent.change(draftField(), { target: { value: 'Repot the basil and the mint' } });
  end();
  await waitFor(() => expectDraft('Half-written note'));
});

it('keeps editing after a failed save and still gives the draft back afterwards', async () => {
  request.mockResolvedValueOnce(false);
  await writeDraft();
  editRow(2);
  click('Save edit');
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Queued edit failed', expect.any(String)));
  expect(draftField()).toHaveValue('Repot the basil');
  fireEvent.click(screen.getByTestId('composer-cancel-edit'));
  expectDraft('Half-written note');
});

it('keeps both the draft and the edit when the queued message was already sent', async () => {
  request.mockRejectedValueOnce(new ApiRequestError('Gone', [], 409, 'queued_message_gone'));
  await writeDraft();
  editRow(2);
  click('Save edit');
  await waitFor(() => expectDraft('Half-written note\n\nRepot the basil'));
});

function deferBridge() {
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

const gone = () => {
  throw new ApiRequestError('Gone', [], 409, 'queued_message_gone');
};

it.each([
  {
    name: 'typing after saving keeps the newer words',
    during: () => fireEvent.change(draftField(), { target: { value: 'Repot the basil, then mulch' } }),
    outcome: () => true,
    still: 'Repot the basil, then mulch',
  },
  {
    name: 'switching rows keeps the new edit',
    during: () => editRow(1),
    outcome: () => true,
    still: 'Water the ferns',
  },
  {
    name: 're-entering the same row keeps it open',
    during: () => {
      fireEvent.click(screen.getByTestId('composer-cancel-edit'));
      editRow(2);
    },
    outcome: () => true,
    still: 'Repot the basil',
  },
  { name: 'a failure after switching rows', during: () => editRow(1), outcome: () => false, still: 'Water the ferns' },
  {
    name: 'an already-sent reply after switching rows',
    during: () => editRow(1),
    outcome: gone,
    still: 'Water the ferns',
  },
])('a late save reply leaves the open edit alone: $name', async ({ during, outcome, still }) => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  click('Save edit');
  during();
  await settle(outcome);
  expect(screen.getByTestId('composer-cancel-edit')).toBeTruthy();
  expect(draftField()).toHaveValue(still);
  fireEvent.click(screen.getByTestId('composer-cancel-edit'));
  await waitFor(() => expectDraft('Half-written note'));
});

it('closes the edit when the reply arrives for an untouched save', async () => {
  const settle = deferBridge();
  await writeDraft();
  editRow(2);
  click('Save edit');
  expect(screen.getByTestId('composer-cancel-edit')).toBeTruthy();
  await settle(() => true);
  await waitFor(() => expectDraft('Half-written note'));
  expect(request).toHaveBeenCalledWith(
    'garden',
    expect.objectContaining({ type: 'edit-queued', messageId: 'queued-2' }),
  );
});

it('names the bot in the reply prompt only inside a bot thread', () => {
  const plain = render(<EmbeddedComposer chatId="garden" />);
  expect(draftField()).toHaveAttribute('placeholder', 'Reply to Mainframe…');
  plain.unmount();
  render(
    <BotThread.Provider value={{ draftKey: 'north', name: 'Iris', title: 'Home · Iris', subtitle: 'Garden' }}>
      <EmbeddedComposer chatId="garden" />
    </BotThread.Provider>,
  );
  expect(draftField()).toHaveAttribute('placeholder', 'Reply to Iris…');
});

it('restores unsent text only on its worker and clears it after delivery', async () => {
  const open = (draftKey: string) =>
    render(
      <BotThread.Provider value={{ draftKey, name: 'Iris', title: 'Iris', subtitle: 'Garden' }}>
        <EmbeddedComposer chatId="garden" />
      </BotThread.Provider>,
    );
  const first = open('north');
  fireEvent.change(draftField(), { target: { value: 'Save the seeds' } });
  first.unmount();
  const second = open('south');
  expect(draftField()).toHaveValue('');
  second.unmount();
  const restored = open('north');
  expect(draftField()).toHaveValue('Save the seeds');
  click('Send');
  await waitFor(() => expect(draftField()).toHaveValue(''));
  restored.unmount();
  open('north');
  expect(draftField()).toHaveValue('');
});
