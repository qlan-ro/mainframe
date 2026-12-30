/** Pictures leave for the computer while the message is written, and a message sent before they are there is let go of. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachPhoto, click, draftField, request, tellUploads, uploadPicture } from './composer-fixture';
import { composerDraftKey, reportSends, useComposerDrafts } from '../../../store/composer-drafts';
import { EmbeddedComposer } from './EmbeddedComposer';

type Upload = { part: (part: number) => void; ready: (id: string) => void; fail: () => void; signal: AbortSignal };
let uploads: Upload[];
const draftKey = composerDraftKey('north', 'garden');
const sent = () => request.mock.calls.map(([, command]) => command);

beforeEach(() => {
  uploads = [];
  uploadPicture.mockImplementation(
    (_chat, _picture, part, signal) =>
      new Promise<string>((ready, reject) => {
        const fail = () => reject(new Error('lost'));
        signal.addEventListener('abort', fail);
        uploads.push({ part, ready, fail, signal });
      }),
  );
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
});

async function attach() {
  render(<EmbeddedComposer chatId="garden" />);
  await attachPhoto();
  await waitFor(() => expect(uploads).toHaveLength(1));
}

it('says how far an added picture is, and sends the message with the picture that is there already', async () => {
  await attach();
  act(() => uploads[0]!.part(0.624));
  expect(screen.getByText('62%')).toBeTruthy();
  await act(async () => uploads[0]!.ready('stored-1'));
  expect(screen.getByText('Ready')).toBeTruthy();

  fireEvent.change(draftField(), { target: { value: 'The total jumps' } });
  await act(async () => click('Send'));
  expect(sent()).toMatchObject([{ type: 'send', text: 'The total jumps', attachmentIds: ['stored-1'] }]);
  expect(sent()[0]).not.toHaveProperty('uploading');
  expect(uploadPicture).toHaveBeenCalledOnce();
});

it('stops sending a picture that is taken off the message', async () => {
  await attach();
  click('Remove fern.jpg');
  expect(uploads[0]!.signal.aborted).toBe(true);
});

it.each([
  ['is there', (upload: Upload) => upload.ready('stored-1'), { attachmentIds: ['stored-1'] }],
  ['gives up', (upload: Upload) => upload.fail(), { failed: true }],
])('keeps the chat told of a sent message’s picture until it %s', async (_name, end, last) => {
  await attach();
  vi.useFakeTimers();
  request.mockImplementationOnce(async (_chat, { key }) => {
    const send = { id: key, key, state: 'sending' as const };
    useComposerDrafts.setState((state) => ({
      copies: { ...state.copies, [key]: { ...send, draftKey, draft: { text: '', images: [] } } },
    }));
    return true;
  });
  await act(async () => click('Send'));
  expect(sent()).toMatchObject([{ type: 'send', uploading: true }]);
  expect(screen.queryByTestId('composer-thumbs')).toBeNull();
  expect(uploads[0]!.signal.aborted).toBe(false);

  const { key } = sent()[0];
  act(() => uploads[0]!.part(0.4));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(tellUploads).toHaveBeenLastCalledWith(expect.objectContaining({ key, at: 1, total: 1, part: 0.4 }));
  for (let tries = 0; tries < 3; tries += 1) {
    end(uploads.at(-1)!);
    await act(() => vi.advanceTimersByTimeAsync(7000));
  }
  expect(tellUploads).toHaveBeenLastCalledWith(expect.objectContaining({ key, ...last }));

  act(() => reportSends(draftKey, []));
  await act(() => vi.advanceTimersByTimeAsync(500));
  tellUploads.mockClear();
  await act(() => vi.advanceTimersByTimeAsync(20000));
  expect(tellUploads).not.toHaveBeenCalled();
});
