import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://north.example', token: 'fixture' }),
}));

import { uploadPicture } from '../upload-picture';

class FakeRequest {
  static last: FakeRequest;
  upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
  onloadend?: () => void;
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  target = '';
  body = '';
  constructor() {
    FakeRequest.last = this;
  }
  open = (method: string, url: string) => void (this.target = `${method} ${url}`);
  setRequestHeader = (name: string, value: string) => void (this.headers[name] = value);
  send = (body: string) => void (this.body = body);
  abort = () => this.onloadend?.();
  answer(status: number, body: string) {
    [this.status, this.responseText] = [status, body];
    this.onloadend?.();
  }
}

const picture = { name: 'fern.jpg', mediaType: 'image/jpeg', base64: 'ZmVybg==' };
async function start(stop = new AbortController()) {
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  const part = vi.fn();
  const upload = uploadPicture('garden', picture, part, stop.signal);
  upload.catch(() => {});
  await vi.waitFor(() => expect(FakeRequest.last?.body).toBeTruthy());
  return { upload, part, xhr: FakeRequest.last };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('puts the picture into the chat’s files, signed in, and says how much of it is there', async () => {
  const { upload, part, xhr } = await start();
  expect(xhr.target).toBe('POST https://north.example/api/chats/garden/attachments');
  expect(xhr.headers.Authorization).toBe('Bearer fixture');
  expect(JSON.parse(xhr.body)).toEqual({
    attachments: [{ name: 'fern.jpg', mediaType: 'image/jpeg', data: 'ZmVybg==' }],
  });
  xhr.upload.onprogress?.({ loaded: 25, total: 100 });
  expect(part).toHaveBeenCalledWith(0.25);
  xhr.answer(200, '{"success":true,"data":{"attachments":[{"id":"stored-1"}]}}');
  await expect(upload).resolves.toBe('stored-1');
});

it.each([
  ['the computer refuses it', (xhr: FakeRequest) => xhr.answer(413, '{"success":false}')],
  ['the answer is no answer', (xhr: FakeRequest) => xhr.answer(200, '<html>')],
])('fails when %s', async (_name, end) => {
  const { upload, xhr } = await start();
  end(xhr);
  await expect(upload).rejects.toThrow('Picture not uploaded');
});
