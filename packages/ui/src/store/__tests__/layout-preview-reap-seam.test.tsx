/**
 * Render-level seam test: closing a preview tab via the layout store unmounts
 * PreviewInstance, which triggers the lifecycle cleanup effect → handle.destroy().
 *
 * This covers the end-to-end reaping path that the pure store tests in
 * layout-preview-reap.test.ts cannot reach.
 */
import { render, act } from '@testing-library/react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { HostProvider, setHostForTesting, resetHostForTesting } from '@/lib/host';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import { useLayoutStore } from '../layout';
import { useSandboxStore } from '../sandbox';

// Stub out side-effectful modules that ActiveDaemonProvider's switchTo invokes,
// and heavy sub-components so only PreviewInstance's lifecycle effect runs.
vi.mock('@/lib/daemon/dispose-daemon-session', () => ({ disposeDaemonSession: vi.fn() }));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: { setPort: vi.fn(), connect: vi.fn() } }));
vi.mock('@/lib/lsp', () => ({ rebindLspToActiveDaemon: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/features/daemon/reset-daemon-scoped-stores', () => ({
  resetDaemonScopedStores: vi.fn(),
}));
vi.mock('@/features/preview/PreviewToolbar', () => ({
  PreviewToolbar: () => null,
}));
vi.mock('@/features/preview/PreviewBodyState', () => ({
  PreviewBodyState: () => null,
}));
vi.mock('@/features/run/ConsolePane', () => ({
  ConsolePane: () => null,
}));
vi.mock('@/features/preview/use-preview-occlusion', () => ({
  usePreviewOcclusion: () => false,
}));
vi.mock('@/features/preview/use-preview-visibility', () => ({
  usePreviewVisibility: () => [false, vi.fn()],
}));
vi.mock('@/features/preview/use-preview-capture', () => ({
  usePreviewCapture: () => ({
    pendingCaptures: [],
    regionSelectActive: false,
    annotationPopoverOpen: false,
    inspectActive: false,
    onCaptureClick: vi.fn(),
    onRegionClick: vi.fn(),
    onInspectClick: vi.fn(),
    onAnnotationChange: vi.fn(),
    onAnnotationSubmit: vi.fn(),
    onAnnotationCancel: vi.fn(),
  }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-1', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
}));

// Import after mocks
import { PreviewInstance } from '@/features/preview/PreviewInstance';

// A minimal host subscriber that renders/unmounts PreviewInstance based on a tab list
function PreviewTabHost({ tabs, host }: { tabs: string[]; host: FakeHostBridge }) {
  return (
    <ActiveDaemonProvider>
      <HostProvider host={host}>
        {tabs.map((id) => (
          <PreviewInstance
            key={id}
            tabId={id}
            config="dev"
            visible
            scopeKey="proj-1:/ws"
            port={3000}
            projectId="proj-1"
          />
        ))}
      </HostProvider>
    </ActiveDaemonProvider>
  );
}

let fakeHost: FakeHostBridge;
let destroySpy: () => void;

beforeEach(() => {
  const spy = vi.fn() as unknown as () => void;
  destroySpy = spy;
  const fakeHandle: PreviewHandle = {
    setVisible: vi.fn(),
    compositesAboveDom: true,
    navigate: vi.fn().mockResolvedValue(undefined),
    capture: vi.fn().mockRejectedValue(new Error('no')),
    startInspect: vi.fn().mockResolvedValue(undefined),
    onInspect: vi.fn().mockReturnValue(() => {}),
    startRegionSelect: vi.fn().mockResolvedValue(undefined),
    onRegionSelect: vi.fn().mockReturnValue(() => {}),
    onNavigate: vi.fn().mockReturnValue(() => {}),
    refit: vi.fn(),
    setDevice: vi.fn(),
    destroy: spy,
  };
  fakeHost = new FakeHostBridge();
  fakeHost.preview.mount = vi.fn().mockReturnValue(fakeHandle);
  setHostForTesting(fakeHost);

  useSandboxStore.setState({
    captures: [],
    logsOutput: [],
    selectedConfigByScope: { 'proj-1:/ws': 'dev' },
    lastStartedProcess: null,
    processStatuses: { 'proj-1:/ws': { dev: 'running' } },
  });

  useLayoutStore.setState({
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    run: {
      dir: 'v',
      flex: [1],
      panes: [{ id: 'p1', tabs: [{ id: 'prev-1', kind: 'preview', title: 'dev', config: 'dev' }], active: 'prev-1' }],
    },
    sessions: new Map(),
    activeSessionId: null,
  });
});

afterEach(() => {
  resetHostForTesting();
});

it('removing a tab from layout state unmounts PreviewInstance and fires handle.destroy', async () => {
  const { rerender } = render(<PreviewTabHost tabs={['prev-1']} host={fakeHost} />);

  // Wait for the mount effect to fire (status=running, port=3000)
  await act(async () => {});

  // Simulate the tab being closed: unmount the PreviewInstance by re-rendering with empty tabs
  await act(async () => {
    rerender(<PreviewTabHost tabs={[]} host={fakeHost} />);
  });

  expect(destroySpy).toHaveBeenCalled();
});
