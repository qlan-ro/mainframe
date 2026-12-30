/** A pending file or image (C14): its tile's name, detail, lead and controls. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';

interface Pending {
  id?: string;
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
  useAuiState: (selector: (s: unknown) => unknown) =>
    selector({ attachment, composer: { attachments: [attachment] }, threadListItem: { id: 't1' }, thread: {} }),
  ComposerPrimitive: {
    Attachments: ({ children }: { children: (of: object) => React.ReactNode }) => <>{children({ attachment })}</>,
  },
  AttachmentPrimitive: {
    Remove: ({ children }: { children: React.ReactNode }) => <span onClick={remove}>{children}</span>,
  },
}));
vi.mock('@/components/ui/assistant-ui/attachment', () => ({
  useAttachmentSrc: () => src,
  AttachmentPreviewDialog: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { draftItemsOf, useDraftContent } from '../../draft-content/draft-content-store';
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

function tile(next: Pending, imageSrc?: string, before = () => {}) {
  attachment = { id: 'f1', type: 'document', ...next };
  useDraftContent.setState({ byThread: {} });
  src = imageSrc;
  before();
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
  ['a file', { name: 'quota-trace.log', file: { size: 14 * 1024 } }, { lead: 'log', detail: 'Add a note' }],
  [
    'a long extension, cut to four letters',
    { name: 'a.properties', file: { size: 2048 } },
    { lead: 'prop', detail: 'Add a note' },
  ],
  ['no extension, shown as an icon', { name: 'Makefile', file: { size: 2048 } }, { lead: '', detail: 'Add a note' }],
  [
    'an upload whose name only looks pasted',
    { name: 'pasted-text-1.txt', file: { size: 1024, type: 'text/plain' } },
    { lead: 'txt', detail: 'Add a note' },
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
    { name: 'a.txt', status: { type: 'incomplete', message: 'Couldn’t read the file' } },
    { lead: 'txt', detail: 'Couldn’t read the file', state: 'error' },
  ],
])('shows %s', (_case, pending, { lead, detail, state = 'done' }) => {
  const el = tile(pending);
  const leadBox = el.querySelector('[aria-hidden]')!;
  expect(leadBox.textContent).toBe(lead);
  expect(leadBox.querySelector('svg') !== null).toBe(lead === '');
  expect(el).toHaveTextContent(`${lead}${pending.name}${detail}`);
  expect(el).toHaveAttribute('data-slot', 'attachment');
  expect(el).toHaveAttribute('data-state', state);
  expect(screen.queryByTestId('composer-attachment-preview')).toBeNull();
});

it('shows a picture with its size over the note, which stays on the card', async () => {
  const el = tile({ name: 'capsule.png', type: 'image', file: { size: 88 * 1024 } }, 'blob:1');
  act(() => images[0]!.onload!());
  fireEvent.click(screen.getByRole('button', { name: 'Add a note on capsule.png' }));
  const input = await screen.findByTestId('composer-note-input');
  expect(screen.getByRole('dialog')).toHaveTextContent('capsule.png · 1280×800 · 88 KB');
  expect(screen.getByRole('button', { name: 'Preview capsule.png' })).toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'Too wide' } });
  expect(el).toHaveTextContent('capsule.pngToo wide');
});

it('previews pasted text, and removing the file takes its note along', async () => {
  const file = new File(['pasted words'], 'pasted-text-1.txt', { type: 'application/vnd.mainframe.pasted-text' });
  tile({ name: file.name, file });
  fireEvent.click(screen.getByRole('button', { name: 'Add a note on pasted-text-1.txt' }));
  expect(await screen.findByText('pasted words')).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('composer-note-input'), { target: { value: 'Odd' } });
  fireEvent.click(screen.getByLabelText('Remove pasted-text-1.txt'));
  expect(remove).toHaveBeenCalledOnce();
  expect(draftItemsOf('t1')).toEqual([]);
});

it.each([
  ['the same file', 'plan.txt', 'plan.txtUse this one'],
  ['another file', 'other.txt', 'other.txtAdd a note'],
])('a note that lost its file goes to %s when that is added', (_what, name, shown) => {
  const note = { on: 'file' as const, id: 'gone', name: 'plan.txt' };
  const el = tile({ id: `new ${name}`, name }, undefined, () => {
    useDraftContent.getState().noteOn('t1', note, 'Use this one');
  });
  expect(el).toHaveTextContent(shown);
  expect(screen.queryAllByTestId('composer-left-note')).toHaveLength(name === note.name ? 0 : 1);
});
