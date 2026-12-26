import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useSandboxStore } from '@/store/sandbox';
import { resetConsoleDrawers } from '../console-drawer';
import { ConsolePane } from '../ConsolePane';

import { cache } from '@/features/terminal/terminal-cache-lifecycle';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

const lines = () =>
  [...screen.getByTestId('run-console-log-lines').querySelectorAll('.xterm-rows > div')]
    .map((line) => line.textContent?.trimEnd())
    .filter(Boolean);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SCOPE = 'proj-1:/repo';

beforeEach(() => {
  const metrics = { width: 7, fontBoundingBoxAscent: 11, fontBoundingBoxDescent: 3 };
  const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => metrics : () => undefined) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('matchMedia', () =>
    Object.assign(new EventTarget(), { matches: false, addListener() {}, removeListener() {} }),
  );
  resetConsoleDrawers();
  useSandboxStore.setState({
    logsOutput: [
      { seq: 1, scopeKey: SCOPE, name: 'dev', data: 'Starting server…\r\n', stream: 'stdout' },
      { seq: 2, scopeKey: SCOPE, name: 'dev', data: 'Error: port in use', stream: 'stderr' },
      { seq: 3, scopeKey: SCOPE, name: 'api', data: 'other process', stream: 'stdout' },
      { seq: 4, scopeKey: 'proj-2:/other', name: 'dev', data: 'other scope', stream: 'stdout' },
    ],
  });
});

it('shows only this launch in a terminal and clears only its output', async () => {
  render(<ConsolePane scopeKey={SCOPE} processName="dev" />);
  await waitFor(() => expect(lines()).toEqual(['Starting server…', 'Error: port in use']), { timeout: 8000 });
  fireEvent.click(screen.getByTestId('run-console-clear'));
  await waitFor(() => expect(lines()).toEqual([]));
  expect(useSandboxStore.getState().logsOutput.map((line) => line.seq)).toEqual([3, 4]);
});

it('keeps the drawer folded to its last line, then opens it to a log that can be dragged taller, down to 60px', async () => {
  render(<ConsolePane scopeKey={SCOPE} processName="dev" variant="drawer" />);
  expect(screen.getByText('Error: port in use')).toBeInTheDocument();
  expect(screen.queryByText('Starting server…')).toBeNull();
  expect(screen.queryByTestId('run-console-resize')).toBeNull();

  fireEvent.click(screen.getByTestId('run-console-drawer-toggle'));
  await waitFor(() => expect(lines()[0]).toBe('Starting server…'));
  const handle = screen.getByTestId('run-console-resize');
  const area = screen.getByTestId('run-console-log-area');
  expect(area.style.height).toBe('150px');
  fireEvent.pointerDown(handle, { clientY: 300, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: 250, pointerId: 1 });
  expect(area.style.height).toBe('200px');
  fireEvent.pointerMove(handle, { clientY: 700, pointerId: 1 });
  expect(area.style.height).toBe('60px');
  fireEvent.pointerUp(handle, { pointerId: 1 });
  fireEvent.pointerMove(handle, { clientY: 100, pointerId: 1 });
  expect(area.style.height).toBe('60px');
});

it('breaks lines only where the process did, and folds to the last of them', async () => {
  const chunk = (seq: number, data: string) => ({ seq, scopeKey: SCOPE, name: 'dev', data, stream: 'stdout' as const });
  useSandboxStore.setState({
    logsOutput: [
      chunk(1, 'VITE rea'),
      chunk(2, 'dy\r\n\r\n  Local: http://local'),
      chunk(3, 'host:5173/\n'),
      chunk(4, '\n'),
    ],
  });
  render(<ConsolePane scopeKey={SCOPE} processName="dev" variant="drawer" />);
  expect(screen.getByText('Local: http://localhost:5173/')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('run-console-drawer-toggle'));
  await waitFor(() => expect(lines()).toEqual(['VITE ready', '  Local: http://localhost:5173/']));
});

it('detaches launch input on a scope switch and releases the display on close', async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  const api = await import('@/lib/api/launch');
  vi.spyOn(api, 'launchTerminal').mockReturnValue({ attach: async () => 'first', write });
  useSandboxStore.getState().setProcessStatus(SCOPE, 'dev', 'running');
  const pane = (scope: string) => (
    <DaemonPortProvider port={3001}>
      <ConsolePane scopeKey={scope} processName="dev" />
    </DaemonPortProvider>
  );
  const { rerender, unmount } = render(pane(SCOPE));
  await waitFor(() => expect(lines()[0]).toBe('Starting server…'));
  const term = [...cache.values()][0]!.term;
  term.input('yes\r');
  await waitFor(() => expect(write).toHaveBeenCalledWith(expect.objectContaining({ run: 'first', data: 'yes\r' })));
  rerender(pane('proj-2:/other'));
  await waitFor(() => expect(lines()).toEqual(['other scope']));
  expect([...cache.values()].map(({ term }) => term)).not.toContain(term);
  unmount();
  expect(cache.size).toBe(0);
});

it('answers a cursor query of the running program, but not one in old output', async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  const api = await import('@/lib/api/launch');
  vi.spyOn(api, 'launchTerminal').mockReturnValue({ attach: async () => 'first', write });
  const { appendLog, setProcessStatus } = useSandboxStore.getState();
  setProcessStatus(SCOPE, 'dev', 'running');
  appendLog(SCOPE, 'dev', 'old\x1b[6n', 'stdout');
  render(
    <DaemonPortProvider port={3001}>
      <ConsolePane scopeKey={SCOPE} processName="dev" />
    </DaemonPortProvider>,
  );
  await waitFor(() => expect(lines()[1]).toContain('old'));
  appendLog(SCOPE, 'dev', 'kept\x1b[6n', 'stdout', true);
  await waitFor(() => expect(lines()[1]).toContain('kept'));
  const sent = () => write.mock.calls.map(([input]) => input.data as string).join('');
  await waitFor(() => expect(write).toHaveBeenCalled());
  expect(sent()).toBe('');
  appendLog(SCOPE, 'dev', '\x1b[6n', 'stdout');
  await waitFor(() => expect(sent()).toMatch(/^\x1b\[\d+;\d+R$/));
});

describe('a large paste', () => {
  const encoder = new TextEncoder();
  const paste = `${'é€😀x'.repeat(20_000)}\r`;
  const dev = (
    <DaemonPortProvider port={3001}>
      <ConsolePane scopeKey={SCOPE} processName="dev" />
    </DaemonPortProvider>
  );
  /** `run` takes `room` pieces, then refuses. */
  async function openWith(run: { id: string; room: number }) {
    const taken: string[] = [];
    const write = vi.fn(async ({ data = '' }: { data?: string }) => {
      if (!data) return;
      expect(encoder.encode(data).length).toBeLessThanOrEqual(65_536);
      if (run.room-- <= 0) throw new Error('The launch did not accept input.');
      taken.push(data);
    });
    const api = await import('@/lib/api/launch');
    vi.spyOn(api, 'launchTerminal').mockReturnValue({ attach: async () => run.id, write });
    useSandboxStore.getState().setProcessStatus(SCOPE, 'dev', 'running');
    render(dev, { wrapper: StrictMode });
    await waitFor(() => expect(write).toHaveBeenCalled());
    [...cache.values()][0]!.term.input(paste);
    return taken;
  }

  it('reaches the program whole and in order, also when React mounts the terminal twice', async () => {
    const taken = await openWith({ id: 'first', room: Infinity });
    await waitFor(() => expect(taken.join('')).toBe(paste));
    expect(taken.join('')).not.toContain('\uFFFD');
  });

  it('goes on from where it stopped after Retry', async () => {
    const run = { id: 'first', room: 2 };
    const taken = await openWith(run);
    const retry = await screen.findByTestId('launch-retry');
    run.room = Infinity;
    fireEvent.click(retry);
    await waitFor(() => expect(taken.join('')).toBe(paste));
  });

  it('gives back what the ended run did not take, and never types it into the next one', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const run = { id: 'first', room: 2 };
    const taken = await openWith(run);
    await screen.findByTestId('launch-retry');
    const { setProcessStatus } = useSandboxStore.getState();
    act(() => setProcessStatus(SCOPE, 'dev', 'failed'));
    Object.assign(run, { id: 'second', room: Infinity });
    act(() => setProcessStatus(SCOPE, 'dev', 'running'));
    fireEvent.click(await screen.findByTestId('launch-copy-unsent'));
    await waitFor(() => expect(screen.queryByTestId('launch-copy-unsent')).toBeNull());
    expect(taken).toHaveLength(2);
    expect(taken.join('') + writeText.mock.calls[0]![0].replace(/\n$/, '\r')).toBe(paste);
  });
});

it('ends the output with a line that says the program is gone, once per run', async () => {
  const { appendLog, setProcessStatus } = useSandboxStore.getState();
  const lastShown = () => lines().slice(-1)[0];
  const gone = () => lines().filter((line) => line === '[process exited]').length;
  act(() => setProcessStatus(SCOPE, 'dev', 'failed'));
  render(<ConsolePane scopeKey={SCOPE} processName="dev" />);
  await waitFor(() => expect(lastShown()).toBe('[process exited]'));
  act(() => setProcessStatus(SCOPE, 'dev', 'running'));
  act(() => appendLog(SCOPE, 'dev', 'again', 'stdout'));
  await waitFor(() => expect(lastShown()).toBe('again'));
  act(() => setProcessStatus(SCOPE, 'dev', 'stopped'));
  await waitFor(() => expect(lastShown()).toBe('[process exited]'));
  expect(gone()).toBe(2);
});
