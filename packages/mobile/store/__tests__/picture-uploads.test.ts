import { beforeEach, expect, it, vi } from 'vitest';

const upload = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn(async (_chatId: string, _id: string, _check: () => void) => {}));
vi.mock('../../lib/upload-picture', () => ({ uploadPicture: upload }));
vi.mock('../../lib/api', () => ({ removeAttachment: remove }));
vi.mock('../servers', async () => {
  const { create } = await import('zustand');
  return { useServersStore: create(() => ({ activeId: 'north', servers: [] })) };
});

import { followDraftPictures, forgetPicture, pictureUpload, takePictures } from '../picture-uploads';

const picture = (uri: string) => ({ uri, name: uri, mediaType: 'image/png', base64: 'aGk=' });
let draft = '';
let drafts = 0;

beforeEach(() => {
  vi.clearAllMocks();
  draft = `draft-${++drafts}`;
});

it('removes a picture from the worker once the person takes it out of the message', async () => {
  upload.mockResolvedValueOnce('stored-1');
  followDraftPictures(draft, 'c', [picture('a')]);
  await vi.waitFor(() => expect(pictureUpload(draft, 'a')?.state).toBe('ready'));
  forgetPicture(draft, 'a');
  expect(remove.mock.calls).toEqual([['c', 'stored-1', expect.any(Function)]]);
});

it('keeps a picture whose message is on its way, or that left the message with it', async () => {
  upload.mockResolvedValueOnce('stored-2');
  followDraftPictures(draft, 'c', [picture('a')]);
  await vi.waitFor(() => expect(pictureUpload(draft, 'a')?.state).toBe('ready'));
  const release = takePictures(draft, ['a']);
  forgetPicture(draft, 'a');
  release();
  followDraftPictures(draft, 'c', []);
  expect(remove).not.toHaveBeenCalled();
});
