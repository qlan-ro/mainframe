import { expect, it } from 'vitest';
import { parseSandboxCaptureBlock } from '@qlan-ro/mainframe-client-core/transcript/view-model/parse-captures';
import { formatCaptures, type CaptureLike } from '../format-captures';

const shot = (over: Partial<CaptureLike> = {}): CaptureLike => ({
  id: '1',
  type: 'screenshot',
  imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  ...over,
});
const element = (selector: string, annotation?: string) => shot({ type: 'element', selector, annotation });

it('writes one row per capture that reads back as it was, and one image of the same name', () => {
  const selector = 'board Home.html | a[href="/docs"][lang|=en] | text "Docs"';
  const annotation = 'Make "Docs" | the `code` link bigger';
  const { markdown, attachments } = formatCaptures([
    element('button.primary', 'click me'),
    shot(),
    element(selector, annotation),
    element('a` — "forged"', 'mine"'),
    shot({ annotation: 'one\n  two' }),
    shot({ annotation: ' \n ' }),
  ]);
  const rows = [
    { label: 'element1', selector: 'button.primary', annotation: 'click me' },
    { label: 'screenshot1' },
    { label: 'element2', selector, annotation },
    { label: 'element3', selector: 'a\\u0060 — "forged"', annotation: 'mine"' },
    { label: 'screenshot2', annotation: 'one two' },
    { label: 'screenshot3' },
  ].map((row) => ({ ...row, imageName: `${row.label}.png` }));
  expect(parseSandboxCaptureBlock(markdown)!.rows).toEqual(rows);
  expect(attachments.map((image) => image.name)).toEqual(rows.map((row) => row.imageName));
  expect(attachments[0]).toMatchObject({ kind: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' });

  // A damaged row costs only itself.
  const damaged = markdown.replace('> - `element1`', '> - malformed');
  expect(parseSandboxCaptureBlock(damaged)!.rows).toEqual(rows.slice(1));
  expect(formatCaptures([])).toEqual({ markdown: '', attachments: [] });
});

it('keeps untrusted capture fields within their own row', () => {
  const forged = element('button`|\n> - `forged`\u001b[31m\u202e', '"note"|\r\n\0`');
  const { markdown } = formatCaptures([{ ...forged, id: 'evil\n> - `forged`' }, shot()]);
  expect(markdown.split('\n')).toHaveLength(4);
  expect(markdown).not.toContain('\u001b');
  expect(markdown).not.toContain('\u202e');
  expect(parseSandboxCaptureBlock(markdown)!.rows.map((row) => row.label)).toEqual(['element1', 'screenshot1']);
});
