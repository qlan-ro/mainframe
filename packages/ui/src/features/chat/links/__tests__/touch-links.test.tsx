/** A reply's links and a tool row's file on the phone: a tap opens, a hold offers the actions the desktop's menu has. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { usePortTunnelsStore } from '@/store/port-tunnels';
import { useUiPrefs } from '@/store/ui-prefs';
import { MessagePathContextMenu } from '../../messages/MessagePathContextMenu';
import { MarkdownBody } from '../../parts/markdown-text';
import { NativeLinkActions, type LinkAction } from '../native-link-actions';

const f = vi.hoisted(() => ({ intent: vi.fn(), openExternal: vi.fn(() => Promise.resolve()), stop: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: f.intent }));
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal: f.openExternal } }) }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => false }));
vi.mock('../../tools/chat-tool-context', async (original) => ({
  ...(await original<object>()),
  useChatId: () => 'chat',
}));
vi.mock('@/lib/api/tunnel-ports', () => ({ startPortTunnel: vi.fn(), stopPortTunnel: f.stop }));

const sheet = vi.fn<(title: string, actions: LinkAction[]) => void>();
const TUNNEL = 'https://quiet-fox.trycloudflare.com';

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  f.stop.mockResolvedValue(undefined);
  useUiPrefs.setState({ openLinksIn: 'browser' });
  useActiveBasesStore.setState({ bases: { projectPath: '/repo' } });
  usePortTunnelsStore.setState({ byPort: {} });
});
afterEach(() => vi.useRealTimers());

function setup(text: string) {
  render(
    <DaemonPortProvider port={31415}>
      <NativeLinkActions.Provider value={sheet}>
        <MessagePathContextMenu>
          <div data-file-path="/repo/src/row.ts">row.ts</div>
          <MarkdownBody text={text} />
        </MessagePathContextMenu>
      </NativeLinkActions.Provider>
    </DaemonPortProvider>,
  );
}
const touch = (element: HTMLElement) =>
  fireEvent(
    element,
    Object.assign(new MouseEvent('pointerdown', { bubbles: true }), { pointerType: 'touch', isPrimary: true }),
  );
const hold = (element: HTMLElement) => {
  touch(element);
  act(() => void vi.advanceTimersByTime(500));
  fireEvent.pointerUp(element);
  fireEvent.click(element, { detail: 1 });
};
const tap = (element: HTMLElement) => {
  touch(element);
  fireEvent.pointerUp(element);
  fireEvent.click(element, { detail: 1 });
};
/** The sheet as the phone gets it: its title, then each action with what it copies, or null when it runs here. */
const offered = () => {
  const [title, actions] = sheet.mock.lastCall!;
  return [title, ...actions.map((action) => [action.label, 'copy' in action ? action.copy : null])];
};
const run = (label: string) => {
  const action = sheet.mock.lastCall![1].find((item) => item.label === label)!;
  if ('run' in action) act(() => action.run());
};
const file = (path: string) => [
  `/repo/${path}`,
  ['Open file', null],
  ['Copy absolute path', `/repo/${path}`],
  ['Copy relative path', path],
];

it.each([
  [
    'a web link',
    '[docs](https://x.dev/a)',
    'docs',
    ['https://x.dev/a', ['Open in browser', null], ['Copy link', 'https://x.dev/a']],
  ],
  ['a mail address', '[mail](mailto:a@x.dev)', 'mail', ['mailto:a@x.dev', ['Copy link', 'mailto:a@x.dev']]],
  ['a file link', '[notes](docs/notes.md)', 'notes', file('docs/notes.md')],
  ['a bare path', 'See /repo/src/a.ts', '/repo/src/a.ts', file('src/a.ts')],
  ['a tool row’s file', 'Done', 'row.ts', file('src/row.ts')],
])('holding %s offers its actions and opens nothing', (_what, text, name, expected) => {
  setup(text);
  hold(screen.getByText(name));
  expect(offered()).toEqual(expected);
  expect([f.intent.mock.calls, f.openExternal.mock.calls]).toEqual([[], []]);
});

it('holding a local server link gives its tunnel’s address and stops the tunnel', () => {
  usePortTunnelsStore.setState({ byPort: { 5173: { state: 'ready', url: TUNNEL, dnsVerified: true } } } as never);
  setup('[app](http://localhost:5173/app)');
  hold(screen.getByText('app'));
  expect(offered()).toEqual([
    `${TUNNEL}/app`,
    ['Open in browser', null],
    ['Stop tunnel', null],
    ['Copy link', `${TUNNEL}/app`],
  ]);
  run('Stop tunnel');
  expect(f.stop).toHaveBeenCalledExactlyOnceWith(31415, 5173);
});

it('opens from a tap, from the sheet, and from a tap that follows a hold', () => {
  setup('[docs](https://x.dev/a) and [notes](docs/notes.md)');
  tap(screen.getByText('docs'));
  hold(screen.getByText('docs'));
  run('Open in browser');
  expect(f.openExternal.mock.calls).toEqual([['https://x.dev/a'], ['https://x.dev/a']]);
  hold(screen.getByText('notes'));
  run('Open file');
  tap(screen.getByText('notes'));
  expect(f.intent.mock.calls.map(([intent]) => intent.path)).toEqual(['docs/notes.md', 'docs/notes.md']);
  hold(screen.getByText('row.ts'));
  run('Open file');
  expect(f.intent).toHaveBeenLastCalledWith({ type: 'open-file', path: '/repo/src/row.ts' });
});

it('offers nothing for a hold on prose', () => {
  setup('Just prose');
  hold(screen.getByText('Just prose'));
  expect(sheet).not.toHaveBeenCalled();
});
