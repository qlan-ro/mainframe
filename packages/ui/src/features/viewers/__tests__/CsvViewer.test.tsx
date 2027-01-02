import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
/** The CSV table: parsing is `csv-parser.test.ts`'s; here it is shown, sorted, filtered and annotated. */
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { CmEditorWithComments } from '@/features/editor/inline-comments/CmEditorWithComments';

vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ chatId: 'chat', projectId: 'proj', projectName: 'Test' }),
}));
vi.mock('@/features/sessions/use-active-draft-config', () => ({ useActiveDraftConfig: () => undefined }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threadListItem: { id: 'test' } }),
  useAui: () => ({ threadListItem: () => ({ initialize: vi.fn() }) }),
}));
const sendMessage = vi.fn();
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => {
  const controller = () => ({ sendMessage, getState: () => ({}) });
  return { chatControllerRegistry: { get: controller, getOrCreate: controller } };
});

let editor: ComponentProps<typeof CmEditorWithComments>;
vi.mock('@/features/editor/inline-comments/CmEditorWithComments', () => ({
  CmEditorWithComments: (props: typeof editor) => {
    editor = props;
    return null;
  },
}));

import { CsvViewer } from '../CsvViewer';

const render = (content: string | null) =>
  rtlRender(<CsvViewer content={content} path="/data/table.csv" />, { wrapper: TooltipProvider });
const footer = () => screen.getByTestId('tab-facts');
/** Each body row as its gutter line number followed by its cells. */
const rows = () =>
  Array.from(document.querySelectorAll('tbody tr'), (row) =>
    Array.from(row.querySelectorAll('td'), (cell) => cell.textContent).slice(0, -1),
  );
const sortBy = (header: string) => fireEvent.click(screen.getByTestId(`viewer-csv-header-${header}`));
const filter = (value: string) => fireEvent.change(screen.getByTestId('viewer-csv-find-field'), { target: { value } });
function draftNote(line: number, text: string) {
  fireEvent.click(screen.getByTestId(`csv-note-add-${line}`));
  fireEvent.change(screen.getByTestId('editor-comment-widget-input'), { target: { value: text } });
}

beforeEach(() => {
  useDraftContent.setState({ byThread: {} });
  sendMessage.mockReset();
});

it.each([
  ['Loading the table…', null],
  ['This table is empty.', ''],
])('says "%s" in place of a table when there is none', (placeholder, content) => {
  render(content);
  expect(screen.getByTestId('viewer-csv')).toHaveTextContent(placeholder);
  expect(screen.queryByRole('table')).toBeNull();
});

it('shows each row beside its source line, which follows the row through a sort and a filter', () => {
  render('name,score\nZoe,10\nAbe,9\nMae,30');
  const [zoe, abe, mae] = [
    ['2', 'Zoe', '10'],
    ['3', 'Abe', '9'],
    ['4', 'Mae', '30'],
  ];
  expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['#', 'name', 'score', '']);
  expect(rows()).toEqual([zoe, abe, mae]);
  expect(footer()).toHaveTextContent('3 rows·2 columns');

  sortBy('name');
  expect(rows()).toEqual([abe, mae, zoe]);
  sortBy('score'); // by value: as text, 10 would come before 9
  expect(rows()).toEqual([abe, zoe, mae]);

  fireEvent.click(screen.getByTestId('viewer-csv-find'));
  filter('zoe');
  expect(rows()).toEqual([zoe]);
  expect(footer()).toHaveTextContent('1 of 3 rows·2 columns');

  fireEvent.click(screen.getByRole('radio', { name: 'Source' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Preview' }));
  expect(rows()).toEqual([zoe]);
  expect(screen.getByRole('textbox', { name: 'Find rows' })).toHaveValue('zoe');
  expect(screen.getByRole('textbox', { name: 'Find rows' })).not.toHaveFocus();
});

it('keeps React keys unique when headers repeat, before and after a sort', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  render('value,value,value\n1,2,3\n4,5,6');
  fireEvent.click(screen.getAllByTestId('viewer-csv-header-value')[0]!);
  expect(error.mock.calls).toEqual([]);
  error.mockRestore();
});

it('notes a row on its source lines, quoting them raw, and carries the notes into Source', () => {
  render('a,b\n1,2\n"x\ny",z\n5,6');
  for (const line of [2, 3]) {
    draftNote(line, `note on ${line}`);
    fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
    expect(screen.getByTestId(`csv-note-marker-${line}`)).toBeInTheDocument();
  }

  fireEvent.click(screen.getByTestId('viewer-csv-source-toggle'));
  expect(editor.model!.notes).toMatchObject([
    { startLine: 2, endLine: 2, lineContent: '1,2', text: 'note on 2' },
    { startLine: 3, endLine: 4, lineContent: '"x\ny",z', text: 'note on 3' },
  ]);
});

it('closes the card of a row the filter hides, but still counts and keeps its note', async () => {
  render('name,note\nAlice,keep\nBob,hide');
  draftNote(3, 'flag this one');
  fireEvent.click(screen.getByTestId('editor-comment-widget-save'));
  fireEvent.click(screen.getByTestId('viewer-csv-find'));
  filter('Alice');
  expect(screen.queryByTestId('csv-note-marker-3')).toBeNull();
  expect(screen.getByTestId('message-comments')).toHaveTextContent('1 comment');
  expect(draftItemsOf('test')).toMatchObject([{ note: 'flag this one' }]);
  expect(sendMessage).not.toHaveBeenCalled();
});

it('opens a row with Enter and offers a comment on its original lines', () => {
  render('name,note\nAlice,"one\ntwo"');
  fireEvent.keyDown(screen.getByTestId('csv-row-2'), { key: 'Enter' });
  expect(screen.getAllByRole('definition')[1]).toHaveTextContent('one two');
  fireEvent.click(screen.getByTestId('csv-add-comment'));
  expect(screen.getByText('Lines 2–3')).toBeInTheDocument();
});

it('Comment opens a note on the row that is pressed, and Escape ends picking', async () => {
  render('name,score\nZoe,10');
  const comment = screen.getByRole('button', { name: 'Comment' });
  fireEvent.click(comment);
  expect(comment).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(comment).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(comment);
  fireEvent.click(screen.getByText('Zoe'));
  expect(await screen.findByRole('textbox')).toBeInTheDocument();
  expect(screen.getByTestId('csv-row-2')).toHaveAttribute('aria-expanded', 'false');
  expect(comment).toHaveAttribute('aria-pressed', 'false');
});

const large = 'name,number\n' + Array.from({ length: 1000 }, (_, i) => 'item,' + i).join('\n');
it('draws a window of a large table', () => {
  render(large);
  expect(screen.getAllByTestId(/^csv-row-/).length).toBeLessThan(150);
});

it('waits for typing to stop before filtering a large table', async () => {
  render(large);
  fireEvent.click(screen.getByTestId('viewer-csv-find'));
  const before = footer().textContent;
  filter('99');
  expect(footer().textContent).toBe(before);
  filter('999');
  expect(await screen.findByText('999')).toBeInTheDocument();
  expect(rows()).toEqual([['1001', 'item', '999']]);
});

it('keeps the row in place when selecting text before and after opening it', () => {
  render('name,score\nAlice,7');
  const row = screen.getByTestId('csv-row-2');
  for (const expanded of [false, true]) {
    const cell = screen.getByText('Alice');
    const range = document.createRange();
    range.selectNodeContents(cell);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    expect(window.getSelection()?.toString()).toBe('Alice');
    fireEvent.click(cell);
    window.getSelection()!.removeAllRanges();
    expect(row).toHaveAttribute('aria-expanded', String(expanded));
    fireEvent.click(row);
  }
});
