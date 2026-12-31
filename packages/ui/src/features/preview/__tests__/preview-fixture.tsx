/** The real preview tab of config `web`, over a fake native webview (`native`) and launch API. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { resetConsoleDrawers } from '@/features/run/console-drawer';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { useLayoutStore } from '@/store/layout';
import { useSandboxStore } from '@/store/sandbox';
import { fakePreviewHandle } from './fake-preview-handle';

const mocks = vi.hoisted(() => ({
  isLocal: true,
  place: {} as { chatId?: string; draftFolder?: string },
  addToDraft: vi.fn(),
  toastError: vi.fn(),
  start: vi.fn(async (..._args: unknown[]) => {}),
  stop: vi.fn(async (..._args: unknown[]) => {}),
}));
// jsdom has no canvas for the console a crash opens.
vi.mock('@/features/terminal/TerminalInstance', () => ({ TerminalInstance: () => null }));
vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => mocks.place.chatId }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj', ...mocks.place }),
}));
vi.mock(import('@/features/sessions/runtime/daemon-port-context'), async (original) => ({
  ...(await original()),
  useDaemonPort: () => 43210,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => mocks.isLocal }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: mocks.toastError, success: vi.fn() } }));
vi.mock('@/lib/api/launch', () => ({ startLaunchConfig: mocks.start, stopLaunchConfig: mocks.stop }));
vi.mock('@/features/chat/composer/draft-content/use-add-to-draft', () => ({ useAddToDraft: () => mocks.addToDraft }));

import { PreviewInstance } from '../PreviewInstance';

export { mocks };
export const SCOPE = 'proj:/wt';
export const host = new FakeHostBridge();
export let native: ReturnType<typeof fakePreviewHandle>;
export const mount = vi.fn((..._args: [HTMLElement, string, object]) => native.handle);

beforeEach(() => {
  vi.clearAllMocks();
  resetConsoleDrawers();
  mocks.isLocal = true;
  mocks.place = { chatId: 'chat-1' };
  mocks.addToDraft.mockReturnValue(true);
  native = fakePreviewHandle();
  host.preview.mount = mount as unknown as typeof host.preview.mount;
  host.shell.openExternal = vi.fn(async () => {});
  setHostForTesting(host);
  useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} } });
  useSandboxStore.setState({ processStatuses: {}, tunnelUrls: {}, tunnelErrors: {} });
});
afterEach(resetHostForTesting);

export const sandbox = () => useSandboxStore.getState();
export const setStatus = (status: LaunchProcessStatus, scope = SCOPE) =>
  act(async () => sandbox().setProcessStatus(scope, 'web', status));
export const renderPreview = () =>
  render(<PreviewInstance tabId="t1" config="web" visible scopeKey={SCOPE} port={3000} projectId="proj" />, {
    wrapper: TooltipProvider,
  });

export const get = (name: string) => screen.getByTestId(`preview-${name}`);
export const query = (name: string) => screen.queryByTestId(`preview-${name}`);

/** Picks a row of the page's … menu. */
export async function pickRow(name: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name }));
}
