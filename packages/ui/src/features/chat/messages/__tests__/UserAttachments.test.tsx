/** The user turn's attachment tiles: files by type and size, images with the capture they came from. */
import { it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import { fileExtMeta } from '../file-ext-colors';
import { PASTED_TEXT_MEDIA_TYPE } from '../../pasted-text';
import { UserAttachments } from '../UserAttachments';

const state = vi.hoisted(() => ({ attachment: {}, meta: {} }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (selector: (s: unknown) => unknown) => selector(state),
  MessagePrimitive: { Attachments: ({ children }: { children: () => ReactNode }) => <>{children()}</> },
}));
vi.mock('@/components/ui/assistant-ui/attachment', () => ({
  useAttachmentSrc: () => 'data:img',
  AttachmentPreviewDialog: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../view-model/message-data', async (original) => ({
  ...(await original<object>()),
  useMainframeMeta: () => state.meta,
}));

/** Draws the one attachment and returns its tile. */
function show(type: 'file' | 'image', name: string, meta: MainframeMessageMeta = {}) {
  Object.assign(state, { attachment: { id: 'a1', name, type }, meta });
  render(<UserAttachments />);
  return screen.getByTestId(`chat-user-attachment-${name}`);
}

it.each([
  ['Layout.tsx', 6554, '.tsx', 'TypeScript · 6.4 KB'],
  ['big.json', 2_200_000, '.json', 'JSON · 2.1 MB'],
  ['notes.md', undefined, '.md', 'Markdown'],
  ['Report.PDF', undefined, '.pdf', 'PDF'],
  ['archive.tar.gz', undefined, '.gz', 'File'],
  ['Makefile', undefined, '.makefile', 'File'],
])('describes the file %s of %s bytes', (name, sizeBytes, ext, description) => {
  const attachmentPreviews = sizeBytes === undefined ? [] : [{ name, kind: 'file' as const, sizeBytes }];
  const tile = show('file', name, { attachmentPreviews });
  expect(screen.getByText(ext)).toBeInTheDocument();
  expect(tile.querySelector('[data-slot="attachment-title"]')!.textContent).toBe(name);
  expect(tile.querySelector('[data-slot="attachment-description"]')!.textContent).toBe(description);
});

it('tells known file types from an unknown one, and from each other, by colour', () => {
  const names = ['report.pdf', 'notes.txt', 'daemon.log', 'data.bin'];
  expect(new Set(names.map((name) => fileExtMeta(name).color)).size).toBe(names.length);
});

it('draws a capture’s selector beside its thumbnail, cut to the card and hoverable', async () => {
  const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  const tile = show('image', 'shot.png', {
    captures: [{ label: 'element1', imageName: 'shot.png', selector: 'nav > .x' }],
  });
  expect(tile.querySelector('img')).toHaveAttribute('src', 'data:img');
  const selector = screen.getByTestId('chat-capture-selector');
  expect(selector.textContent).toBe('nav > .x');
  width.mockRestore();
  await userEvent.hover(selector);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('nav > .x');
  // Above the trigger's `absolute inset-0` overlay, which would keep the selector's tooltip from opening.
  expect(tile.querySelector('[data-slot="attachment-content"]')).toHaveClass('relative', 'z-20');
});

it.each([
  ['whose capture has no selector', [{ label: 'element1', imageName: 'shot.png' }]],
  ['without a capture', []],
])('draws an image %s as its thumbnail alone', (_what, captures) => {
  const tile = show('image', 'shot.png', { captures });
  expect(tile.querySelector('img')).toHaveAttribute('src', 'data:img');
  expect(tile.querySelector('[data-slot="attachment-content"]')).toBeNull();
});

it('offers the preview of a pasted text only once the daemon has it', () => {
  const pasted = { id: 'a1', name: 'Pasted text.txt', kind: 'file' as const, mediaType: PASTED_TEXT_MEDIA_TYPE };
  show('file', pasted.name, { attachmentPreviews: [pasted], pending: true });
  expect(screen.queryByTestId('chat-pasted-text-preview')).toBeNull();
  cleanup();
  show('file', pasted.name, { attachmentPreviews: [pasted] });
  expect(screen.getByTestId('chat-pasted-text-preview')).toBeInTheDocument();
});

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useKnownDaemonPort: () => 1 }));
vi.mock('@/lib/api/attachments', () => ({
  getAttachment: async () => ({ data: 'bG9nIGVudHJ5', name: 'output.log', mediaType: 'text/plain' }),
}));

it('opens the stored log from its sent tile', async () => {
  Object.assign(state, { threadListItem: { remoteId: 'session' } });
  show('file', 'output.log', { attachmentPreviews: [{ id: 'a1', kind: 'file', name: 'output.log' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Open output.log' }));
  expect(await screen.findByText('log entry')).toBeVisible();
});
