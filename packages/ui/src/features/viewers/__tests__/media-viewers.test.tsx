/** The image, SVG and PDF viewers inside their shared shell: what they show, their header controls and their footer. */
import { act, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import type { ComponentProps, ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { CmEditorWithComments } from '@/features/editor/inline-comments/CmEditorWithComments';
import { getHost } from '@/lib/host';

vi.mock('@/features/workspace-tab/CommentsButton', () => ({ CommentsButton: () => null }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
// The note model's send path reads these; nothing here sends.
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAuiState: () => undefined,
  useAui: () => ({ threadListItem: () => ({ initialize: vi.fn() }) }),
}));

let editor: ComponentProps<typeof CmEditorWithComments>;
vi.mock('@/features/editor/inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: typeof editor) => {
    editor = props;
    return <div data-testid="editor" />;
  },
}));

import { ImageViewer } from '../ImageViewer';
import { PdfViewer } from '../PdfViewer';
import { SvgViewer } from '../SvgViewer';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: TooltipProvider });
const footer = () => screen.getByTestId('tab-facts');
// Radix tabs activate on mouse-down, not click.
const choose = (testId: string) => fireEvent.click(screen.getByTestId(testId));

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
});

it.each([
  ['image', <ImageViewer src={null} path="/a/photo.png" />, 'Loading the picture…'],
  ['svg', <SvgViewer content={null} path="/a/icon.svg" />, 'Loading the picture…'],
  ['pdf', <PdfViewer base64={null} mimeType="application/pdf" path="/a/spec.pdf" />, 'Loading the PDF…'],
])('the %s viewer says it is loading until its file arrives', (kind, viewer, placeholder) => {
  render(viewer);
  const root = screen.getByTestId(`viewer-${kind}`);
  expect(root).toHaveTextContent(placeholder);
  expect(root.querySelector('img, embed')).toBeNull();
});

const PNG = `data:image/png;base64,${'A'.repeat(8192)}`;

it('an image reports its size once loaded, and can zoom from Fit', () => {
  render(<ImageViewer src={PNG} path="/a/photo.png" />);
  const image = screen.getByTestId('viewer-image').querySelector('img')!;
  expect(image).toHaveAttribute('src', PNG);
  Object.defineProperties(screen.getByTestId('viewer-image'), {
    clientWidth: { value: 432 },
    clientHeight: { value: 1000 },
  });
  Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
  fireEvent.load(image);
  expect(footer()).toHaveTextContent('800 × 600·6 KB50%');

  const [zoomIn, zoomOut] = ['viewer-image-zoom-in', 'viewer-image-zoom-out'].map((id) => screen.getByTestId(id));
  expect(zoomIn).toBeEnabled();
  expect(zoomOut).toBeEnabled();
  choose('viewer-image-actual-toggle');
  expect(zoomOut).toBeEnabled();
  expect(footer()).toHaveTextContent('100%');
  fireEvent.click(zoomIn!);
  expect(footer()).toHaveTextContent('125%');
  choose('viewer-image-actual-toggle'); // already chosen: must not reset the zoom
  expect(footer()).toHaveTextContent('125%');
});

it('an image opens full size, where it can be copied', async () => {
  vi.stubGlobal('ClipboardItem', class {});
  Object.defineProperty(navigator, 'clipboard', { value: { write: vi.fn() }, configurable: true });
  render(<ImageViewer src={PNG} path="/a/photo.png" />);
  fireEvent.click(screen.getByTestId('chat-image-zoom-trigger'));
  fireEvent.contextMenu(await screen.findByTestId('chat-image-zoom-image'));
  expect(screen.getByTestId('image-copy')).toHaveTextContent('Copy image');
  vi.unstubAllGlobals();
});

it('an SVG previews as an image, opens its source read-only, and keeps its notes and drafts across the toggle', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
  render(<SvgViewer content={svg} path="/a/icon.svg" />);
  const tabs = () => ['preview', 'source'].map((mode) => screen.getByTestId(`viewer-svg-${mode}-toggle`));
  const selected = () => tabs().map((tab) => tab!.getAttribute('aria-checked'));
  const image = () => screen.queryByAltText('SVG preview');

  expect(tabs().map((tab) => tab!.textContent)).toEqual(['Preview', 'Source']);
  expect(selected()).toEqual(['true', 'false']);
  expect(image()).toHaveAttribute('src', 'blob:file');
  expect(screen.queryByTestId('editor')).toBeNull();
  expect(footer()).toHaveTextContent('10 × 10·0.1 KB');

  choose('viewer-svg-source-toggle');
  expect(selected()).toEqual(['false', 'true']);
  expect(image()).toBeNull();
  expect(screen.getByTestId('viewer-svg-source')).toHaveClass('mf-editor-selectable');
  const path = '/a/icon.svg';
  expect(editor).toMatchObject({ value: svg, language: 'html', readOnly: true, path, filePath: path });
  act(() => void editor.model!.addNote({ startLine: 1, endLine: 1, lineContent: svg }));
  const { id } = editor.model!.notes[0]!;
  act(() => editor.model!.setText(id, 'looks fine'));
  expect(screen.queryByTestId('message-comments')).toBeNull();

  choose('viewer-svg-preview-toggle');
  expect(image()).toBeInTheDocument();
  expect(screen.queryByTestId('editor')).toBeNull();
  expect(screen.queryByTestId('message-comments')).toBeNull();

  choose('viewer-svg-source-toggle');
  expect(editor.model!.notes).toMatchObject([{ id, text: 'looks fine' }]);
});

it.each([
  ['no size', '<svg xmlns="http://www.w3.org/2000/svg"><path stroke-width="2"/></svg>', '0.1 KB'],
  ['a width and height only', "<svg width='24' height='12'></svg>", '24 × 12·0 KB'],
  ['a relative width', '<svg width="100%" viewBox="0,0,96,48"></svg>', '96 × 48·0 KB'],
])('an SVG with %s says its size', (_, svg, text) => {
  render(<SvgViewer content={svg} path="/a/icon.svg" />);
  expect(footer()).toHaveTextContent(text);
});

it('a PDF embeds inline and opens in its default app', () => {
  const openPath = vi.spyOn(getHost().fs, 'openPath').mockResolvedValue(undefined);
  render(<PdfViewer base64={btoa('%PDF-1.4'.repeat(256))} mimeType="application/pdf" path="/a/spec.pdf" />);
  expect(screen.getByLabelText('PDF viewer')).toHaveAttribute('src', 'blob:file');
  expect(footer()).toHaveTextContent('2 KB');
  fireEvent.click(screen.getByTestId('viewer-pdf-fallback'));
  expect(openPath).toHaveBeenCalledWith('/a/spec.pdf');
});

it('explains a damaged image instead of waiting forever', () => {
  render(<ImageViewer src={PNG} path="/broken.png" />);
  fireEvent.error(screen.getByTestId('viewer-image').querySelector('img')!);
  expect(screen.getByRole('alert')).toHaveTextContent('damaged');
});

it.each([
  ['the whole picture for a press that slips by a pixel', 1, [800, 600], 'Whole picture'],
  ['the part that was dragged over', 40, [80, 80], 'Region 80 × 80'],
])('a comment on a picture takes %s', (_, drag, size, place) => {
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300));
  Element.prototype.setPointerCapture = vi.fn();
  render(<ImageViewer src={PNG} path="/a/photo.png" />);
  const image = screen.getByTestId('viewer-image').querySelector('img')!;
  Object.defineProperties(image, {
    naturalWidth: { value: 800 },
    naturalHeight: { value: 600 },
    clientWidth: { value: 400 },
    clientHeight: { value: 300 },
  });
  fireEvent.load(image);
  fireEvent.click(screen.getByTestId('tab-comment'));
  const cover = screen.getByTestId('image-select');
  fireEvent.pointerDown(cover, { clientX: 100, clientY: 100 });
  fireEvent.pointerUp(cover, { clientX: 100 + drag, clientY: 100 + drag });
  expect(screen.getByRole('textbox', { name: `Note on ${place}` })).toBeVisible();
  expect(drawImage.mock.lastCall!.slice(-2)).toEqual(size);
  vi.restoreAllMocks();
});
