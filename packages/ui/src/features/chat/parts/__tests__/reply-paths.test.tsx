import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { HostProvider } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { NativeMessageActions } from '../../messages/native-message-actions';
import { Prose } from '../../messages/turn/Prose';
import { MarkdownBody } from '../markdown-text';
import { item, mountState, shown, threadState } from './transcript-harness';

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

it.each(['claude', 'codex', 'mock-cli'])('links %s text in a streamed reply and on replay', async (adapterId) => {
  const text = paths + ' and `' + paths + '`';
  const reply = (value: string, running: boolean, origin: 'live' | 'replay' = 'live') => ({
    ...threadState([item(value, { origin, streaming: running })], { running }),
    chatConfig: { adapterId } as Chat,
  });
  const { update, unmount } = mountState(reply('(/repo/', true));
  await update(reply(text, true));
  const expected = ['/repo/src/a.ts:12:3', 'file:///repo/a%20b.ts', '/repo/src/a.ts:12:3', 'file:///repo/a%20b.ts'];
  await waitFor(() => expect(shown()).toBe(paths + ' and ' + paths));
  expect(labels()).toEqual(expected);
  await update(reply(text, false));
  expect(labels()).toEqual(expected);
  unmount();
  mountState(reply(text, false, 'replay'));
  expect(labels()).toEqual(expected);
  fireEvent.click(chips()[0]!);
  expect(emitSurfaceIntent).toHaveBeenCalledWith({ type: 'open-file', path: '/repo/src/a.ts', line: 11, character: 2 });
  expect(screen.getAllByTestId('chat-fileref-/repo/a b.ts')).toHaveLength(2);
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

it('preserves the whole home path in inline code when the desktop has no home', async () => {
  const { container } = render(<MarkdownBody text={'~/notes/a.md and `~/notes/a.md`'} />);
  await act(async () => {});
  expect(container.querySelector('code')).toHaveTextContent('~/notes/a.md');
  expect(chips()).toHaveLength(0);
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
