import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { NativeMessageActions } from '../../messages/native-message-actions';
import { Prose } from '../../messages/turn/Prose';
import { MarkdownBody } from '../markdown-text';
import { installRevealClock, item, mountState, shown, threadState, tick } from './transcript-harness';

const { emitSurfaceIntent } = vi.hoisted(() => ({ emitSurfaceIntent: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent }));

const local = getActiveDaemon();
afterEach(() => {
  emitSurfaceIntent.mockClear();
  setActiveDaemon(local);
});

const chips = () => screen.queryAllByTestId(/^chat-fileref-/);
const labels = () => chips().map((link) => link.textContent);
const paths = '(/repo/src/a.ts:12:3), file:///repo/a%20b.ts';

describe('streaming paths', () => {
  installRevealClock();

  it('links the same text while streaming, after settlement and on replay', async () => {
    const text = paths + ' and `' + paths + '`';
    const reply = (value: string, running: boolean, origin: 'live' | 'replay' = 'live') =>
      threadState([item(value, { origin, streaming: running })], { running });
    const { update, unmount } = mountState(reply('(/repo/', true));
    // Streamdown supplies the closing backtick until the final chunk arrives.
    await update(reply(text.slice(0, -1), true));
    tick(500);
    const expected = ['/repo/src/a.ts:12:3', 'file:///repo/a%20b.ts', '/repo/src/a.ts:12:3', 'file:///repo/a%20b.ts'];
    expect(shown()).toBe(paths + ' and ' + paths);
    expect(labels()).toEqual(expected);
    await update(reply(text, false));
    tick(500);
    expect(labels()).toEqual(expected);
    unmount();
    mountState(reply(text, false, 'replay'));
    expect(labels()).toEqual(expected);
    fireEvent.click(chips()[0]!);
    expect(emitSurfaceIntent).toHaveBeenCalledWith({
      type: 'open-file',
      path: '/repo/src/a.ts',
      line: 11,
      character: 2,
    });
    expect(screen.getAllByTestId('chat-fileref-/repo/a b.ts')).toHaveLength(2);
  });
});

it('links only qualified relative paths inside inline code', () => {
  const relative = 'src/a.ts:12 ./src/a.ts ../lib/a.ts';
  const ambiguous =
    'README.md and/or / /review /repo/ /repo/src/ example.com/a.ts //example.com/a.ts file://example.com/a.ts';
  const text = relative + ' ' + ambiguous + ' file:///repo/ https://example.com/a.ts vscode://file/repo/a.ts';
  render(<MarkdownBody text={text + ' `' + text + '`'} />);
  expect(labels()).toEqual(['src/a.ts:12', './src/a.ts', '../lib/a.ts']);
  fireEvent.click(chips()[0]!);
  expect(emitSurfaceIntent).toHaveBeenCalledWith({ type: 'open-file', path: 'src/a.ts', line: 11, character: 0 });
});

it('preserves quotes and punctuation and decodes each target only once', () => {
  const text = '“/Makefile.md”, [/bin/tool] and (file://localhost/repo/a%2520b.ts).';
  const { container } = render(<MarkdownBody text={text} />);
  expect(container.textContent).toBe(text);
  expect(labels()).toEqual(['/Makefile.md', '/bin/tool', 'file://localhost/repo/a%2520b.ts']);
  expect(screen.getByTestId('chat-fileref-/repo/a%20b.ts')).toBeInTheDocument();
});

it('keeps balanced delimiters inside paths and strips surrounding punctuation', () => {
  const route = 'demo/app/chat/[chatId].tsx';
  const layout = 'demo/app/(tabs)/_layout.tsx';
  const prose = '/repo/app/(tabs)/[id].tsx:42';
  const text = 'See (' + prose + '), `' + route + '` and `[' + layout + ']. (tabs)/feed.tsx [locale]/index.tsx`';
  render(<MarkdownBody text={text} />);
  expect(labels()).toEqual([prose, route, layout, '(tabs)/feed.tsx', '[locale]/index.tsx']);
});

it.each(['[...slug]/page.tsx', '[[...slug]]/page.tsx'])('opens the full catch-all route %s', (route) => {
  render(<MarkdownBody text={'See `' + route + '`'} />);
  expect(labels()).toEqual([route]);
  fireEvent.click(chips()[0]!);
  expect(emitSurfaceIntent).toHaveBeenCalledWith(expect.objectContaining({ path: route }));
});

it.each(["O'Connor", 'O’Connor'])('keeps apostrophes inside %s and surrounding quotes outside', (name) => {
  const path = `/repo/${name}/src/a.ts`;
  const label = path + ':12';
  const text = `'${label}', ${label} and \`‘${label}’\``;
  const { container } = render(<MarkdownBody text={text} />);
  expect(container.textContent).toBe(text.replaceAll('`', ''));
  expect(labels()).toEqual([label, label, label]);
  for (const link of chips()) {
    fireEvent.click(link);
    expect(emitSurfaceIntent).toHaveBeenLastCalledWith({ type: 'open-file', path, line: 11, character: 0 });
  }
});

it.each([
  ['/repo/src/a.ts#L42C3', '/repo/src/a.ts', 2],
  ['`a/src/a.ts#L42`', 'a/src/a.ts', 0],
  ['`b/src/a.ts#L42C3`', 'b/src/a.ts', 2],
] as const)('opens %s at the specified position without stripping path segments', (text, path, character) => {
  render(<MarkdownBody text={text} />);
  fireEvent.click(screen.getByRole('link', { name: text.replaceAll('`', '') }));
  expect(emitSurfaceIntent).toHaveBeenCalledWith({ type: 'open-file', path, line: 41, character });
});

it('keeps existing links and inline labels intact and leaves fences alone', () => {
  const host = new FakeHostBridge();
  const external = vi.spyOn(host.shell, 'openExternal').mockResolvedValue();
  const text = [
    '[`src/a.ts`](/repo/b.ts) [**/repo/c.ts**](src/d.ts) [file](file:///repo/e.ts)',
    'https://example.com/a.ts vscode://file/repo/a.ts [`src/f.ts`](https://example.com/f.ts)',
    '\n```sh\ncat /repo/a.ts src/a.ts\n```',
  ].join('\n');
  render(
    <HostProvider host={host}>
      <MarkdownBody text={text} />
    </HostProvider>,
  );
  expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
    ['src/a.ts', '/repo/b.ts'],
    ['/repo/c.ts', 'src/d.ts'],
    ['file', 'file:///repo/e.ts'],
    ['https://example.com/a.ts', 'https://example.com/a.ts'],
    ['vscode://file/repo/a.ts', 'vscode://file/repo/a.ts'],
    ['src/f.ts', 'https://example.com/f.ts'],
  ]);
  fireEvent.click(screen.getByText('vscode://file/repo/a.ts'));
  expect(external).toHaveBeenCalledWith('vscode://file/repo/a.ts');
});

it('uses a known local home and drops both file actions when switching to a remote daemon', async () => {
  const host = new FakeHostBridge({ app: { getHomedir: '/local' } });
  const text = '~/notes/a.md and `~/notes/a.md`';
  const { container } = render(
    <HostProvider host={host}>
      <MarkdownBody text={text} />
    </HostProvider>,
  );
  await waitFor(() => expect(labels()).toEqual(['~/notes/a.md', '~/notes/a.md']));
  fireEvent.click(chips()[0]!);
  expect(emitSurfaceIntent).toHaveBeenCalledWith(expect.objectContaining({ path: '/local/notes/a.md' }));
  act(() => setActiveDaemon({ ...local, id: 'remote', kind: 'remote' }));
  expect(chips()).toHaveLength(0);
  expect(container.textContent).toBe('~/notes/a.md and ~/notes/a.md');
  expect(container.querySelector('code')).toHaveTextContent('~/notes/a.md');
});

it.each(['empty', 'error'])('retries the home lookup when a reply reopens after an %s result', async (outcome) => {
  const host = new FakeHostBridge({ app: { getHomedir: '/local' } });
  const home = vi.spyOn(host.app, 'getHomedir');
  if (outcome === 'empty') home.mockResolvedValueOnce('');
  else home.mockRejectedValueOnce(new Error('Unavailable'));
  const reply = (
    <HostProvider host={host}>
      <MarkdownBody text={'~/notes/a.md and `~/notes/a.md`'} />
    </HostProvider>
  );
  const { container, unmount } = render(reply);
  await act(async () => {});
  expect(container.querySelector('code')).toHaveTextContent('~/notes/a.md');
  expect(chips()).toHaveLength(0);
  unmount();
  render(reply);
  await waitFor(() => expect(labels()).toEqual(['~/notes/a.md', '~/notes/a.md']));
  for (const link of chips()) expect(link).toHaveAttribute('data-file-path', '/local/notes/a.md');
});

it('leaves tool prose and native replies alone', () => {
  const text = '/repo/a.ts and `src/a.ts`';
  render(
    <>
      <Prose text={text} />
      <NativeMessageActions.Provider value={vi.fn()}>
        <MarkdownBody text={text} />
      </NativeMessageActions.Provider>
    </>,
  );
  expect(chips()).toHaveLength(0);
});
