import { afterEach, expect, it, vi } from 'vitest';
import { readHtmlPreview } from '../html-previews';

afterEach(() => vi.unstubAllGlobals());

const worker = (answer: Response) => {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => answer);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const stored = (html: string) => Response.json({ success: true, data: { html } });

it('gives back the page as the agent wrote it', async () => {
  const html = '<!doctype html><meta charset="utf-8"><h1>Load "test"</h1><script>start()</script>';
  const fetch = worker(stored(html));
  expect(await readHtmlPreview('c', 'hp_1', 'call')).toBe(html);
  expect(fetch.mock.calls[0]?.[0]).toMatch(/\/api\/chats\/c\/html-previews\/hp_1\?toolCallId=call$/);
});

it('names the encoding of a page that doesn’t, so its letters stay whole in a file', async () => {
  worker(stored('<p>naïve</p>'));
  expect(await readHtmlPreview('c', 'hp_1', 'call')).toBe('<!doctype html><meta charset="utf-8">\n<p>naïve</p>');
});

it('says why when the page is gone', async () => {
  worker(Response.json({ success: false, error: 'Preview not found' }, { status: 404 }));
  await expect(readHtmlPreview('c', 'hp_1', 'call')).rejects.toThrow('Preview not found');
});
