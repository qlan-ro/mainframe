import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { readHtmlPreview } from '../html-previews';

/** The daemon's own files, so a change to how it carries a page fails here. */
const carrier = (name: string) =>
  readFileSync(
    resolve(__dirname, '../../../../../core-rs/crates/mainframe-server/src/routes/html_previews', name),
    'utf8',
  );
const carried = (html: string) =>
  carrier('host.html').replace('"__PAGE__"', () =>
    JSON.stringify(carrier('head.html') + html).replace(/</g, '\\u003c'),
  );

const answer = vi.fn<() => Response>();
afterEach(() => vi.unstubAllGlobals());

function worker(document: Response) {
  answer.mockReturnValueOnce(Response.json({ success: true, data: { ticket: 'once' } })).mockReturnValueOnce(document);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer()),
  );
}

it('gives back the page with its own scripts, and without what the chat adds to it', async () => {
  const html = '<h1>Load "test"</h1>\u2028<script>const page = "x";\nstart()</script>';
  worker(new Response(carried(html)));
  const page = await readHtmlPreview('c', 'hp_1', 'call');
  expect(page.endsWith(html)).toBe(true);
  expect(page).toContain('charset="utf-8"');
  expect(page).not.toContain('postMessage');
});

it('says that the page did not come when the ticket is refused', async () => {
  worker(new Response('Preview not found', { status: 404 }));
  await expect(readHtmlPreview('c', 'hp_1', 'call')).rejects.toThrow('The worker didn’t send the page');
});
