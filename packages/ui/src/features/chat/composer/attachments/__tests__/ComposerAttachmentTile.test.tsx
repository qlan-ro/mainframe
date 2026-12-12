/** A pending file or image (C14): its tile's name, detail, lead and controls. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';

interface Pending {
  name: string;
  type?: string;
  file?: { size: number; type?: string };
  status?: { type: string; message?: string };
}

let attachment: Pending;
let src: string | undefined;
const remove = vi.fn();

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({}),
  useAuiState: (selector: (s: unknown) => unknown) => selector({ attachment, threadListItem: { id: 't1' } }),
  ComposerPrimitive: {
    Attachments: ({ children }: { children: () => React.ReactNode }) => <>{children()}</>,
  },
  AttachmentPrimitive: {
    Remove: ({ children }: { children: React.ReactNode }) => <span onClick={remove}>{children}</span>,
  },
}));
vi.mock('@/components/ui/assistant-ui/attachment', () => ({
  useAttachmentSrc: () => src,
  AttachmentPreviewDialog: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { ComposerAttachments } from '../ComposerAttachmentStrip';

const images: FakeImage[] = [];
class FakeImage {
  onload?: () => void;
  src = '';
  naturalWidth = 1280;
  naturalHeight = 800;
  constructor() {
    images.push(this);
  }
}

function tile(next: Pending, imageSrc?: string) {
  attachment = { type: 'document', ...next };
  src = imageSrc;
  render(
    <TooltipProvider>
      <ComposerAttachments />
    </TooltipProvider>,
  );
  return screen.getByTestId('composer-attachment-tile');
}

beforeEach(() => {
  images.length = 0;
  vi.stubGlobal('Image', FakeImage);
});
afterEach(() => vi.unstubAllGlobals());

it.each<[string, Pending, { lead: string; detail: string; state?: string }]>([
  ['a file', { name: 'quota-trace.log', file: { size: 14 * 1024 } }, { lead: 'log', detail: '14 KB' }],
  [
    'a long extension, cut to four letters',
    { name: 'a.properties', file: { size: 2048 } },
    { lead: 'prop', detail: '2 KB' },
  ],
  ['no extension, shown as an icon', { name: 'Makefile', file: { size: 2048 } }, { lead: '', detail: '2 KB' }],
  ['an unknown size, named by its kind', { name: 'notes.md' }, { lead: 'md', detail: 'Markdown' }],
  [
    'an upload whose name only looks pasted',
    { name: 'pasted-text-1.txt', file: { size: 1024, type: 'text/plain' } },
    { lead: 'txt', detail: '1 KB' },
  ],
  [
    'a read in progress',
    { name: 'a.txt', status: { type: 'running' } },
    { lead: 'txt', detail: 'Reading file…', state: 'processing' },
  ],
  [
    'a failed read',
    { name: 'a.txt', status: { type: 'incomplete' } },
    { lead: 'txt', detail: 'Read failed', state: 'error' },
  ],
  [
    'a failed read with a reason',
    { name: 'a.txt', status: { type: 'incomplete', message: 'Could not read the file' } },
    { lead: 'txt', detail: 'Could not read the file', state: 'error' },
  ],
])('shows %s, with nothing to preview', (_case, pending, { lead, detail, state = 'done' }) => {
  const el = tile(pending);
  const leadBox = el.querySelector('[aria-hidden]')!;
  expect(leadBox.textContent).toBe(lead);
  expect(leadBox.querySelector('svg') !== null).toBe(lead === '');
  expect(el).toHaveTextContent(`${lead}${pending.name}${detail}`);
  expect(el).toHaveAttribute('data-slot', 'attachment');
  expect(el).toHaveAttribute('data-state', state);
  expect(screen.queryByTestId('composer-attachment-preview')).toBeNull();
});

it('shows an image as its thumbnail, dimensions and size, and opens it', async () => {
  const el = tile({ name: 'capsule.png', type: 'image', file: { size: 88 * 1024 } }, 'blob:1');
  expect(el.querySelector('img')).toHaveAttribute('src', 'blob:1');
  expect(el).toHaveTextContent('88 KB');
  act(() => images[0]!.onload!());
  await waitFor(() => expect(el).toHaveTextContent('1280×800 · 88 KB'));
  expect(screen.getByRole('button', { name: 'Preview capsule.png' })).toBeInTheDocument();
});

it('previews pasted text, and removes the tile through the attachment primitive', () => {
  const file = new File(['text'], 'pasted-text-1.txt', { type: 'application/vnd.mainframe.pasted-text' });
  tile({ name: file.name, file });
  expect(screen.getByRole('button', { name: 'Preview pasted-text-1.txt' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove pasted-text-1.txt' }));
  expect(remove).toHaveBeenCalledOnce();
});
