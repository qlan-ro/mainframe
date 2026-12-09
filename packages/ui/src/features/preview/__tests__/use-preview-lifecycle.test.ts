// @vitest-environment jsdom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { HostProvider, setHostForTesting, resetHostForTesting } from '@/lib/host';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';

import { usePreviewLifecycle } from '../use-preview-lifecycle';

let fakeHost: FakeHostBridge;
let fakeHandle: PreviewHandle;

beforeEach(() => {
  fakeHandle = {
    setVisible: vi.fn(),
    compositesAboveDom: true,
    navigate: vi.fn().mockResolvedValue(undefined),
    capture: vi.fn().mockResolvedValue(new Uint8Array()),
    startInspect: vi.fn().mockResolvedValue(undefined),
    onInspect: vi.fn().mockReturnValue(() => {}),
    startRegionSelect: vi.fn().mockResolvedValue(undefined),
    onRegionSelect: vi.fn().mockReturnValue(() => {}),
    onNavigate: vi.fn().mockReturnValue(() => {}),
    refit: vi.fn(),
    reanchor: vi.fn(),
    setDevice: vi.fn(),
    destroy: vi.fn(),
  };
  fakeHost = new FakeHostBridge();
  fakeHost.preview.mount = vi.fn().mockReturnValue(fakeHandle);
  setHostForTesting(fakeHost);
});

afterEach(() => {
  resetHostForTesting();
});

function wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(HostProvider, { host: fakeHost, children });
}

it('does NOT mount before status is running (port-readiness gating)', () => {
  const anchorRef = { current: null };
  const containerRef = { current: document.createElement('div') };
  renderHook(
    () =>
      usePreviewLifecycle({
        status: 'starting',
        port: null,
        resolvedUrl: null,
        anchorRef,
        containerRef,
        projectId: 'p1',
        device: 'desktop',
      }),
    { wrapper },
  );
  expect(fakeHost.preview.mount).not.toHaveBeenCalled();
});

it('calls handle.destroy when status transitions from running to stopped', async () => {
  const anchorRef = { current: null };
  const containerRef = { current: document.createElement('div') };
  const { rerender } = renderHook(
    (props: { status: string; port: number | null; resolvedUrl: string | null }) =>
      usePreviewLifecycle({
        status: props.status as Parameters<typeof usePreviewLifecycle>[0]['status'],
        port: props.port,
        resolvedUrl: props.resolvedUrl,
        anchorRef,
        containerRef,
        projectId: 'p1',
        device: 'desktop',
      }),
    {
      initialProps: {
        status: 'running',
        port: 3000 as number | null,
        resolvedUrl: 'http://localhost:3000' as string | null,
      },
      wrapper,
    },
  );
  await act(async () => {});
  vi.mocked(fakeHandle.destroy).mockReset();
  await act(async () => {
    rerender({ status: 'stopped', port: null, resolvedUrl: null });
  });
  expect(fakeHandle.destroy).toHaveBeenCalled();
});

it('calls handle.destroy when the scope entry drops (running → null)', async () => {
  const anchorRef = { current: null };
  const containerRef = { current: document.createElement('div') };
  const { rerender } = renderHook(
    (props: { status: string | null; port: number | null; resolvedUrl: string | null }) =>
      usePreviewLifecycle({
        status: props.status as Parameters<typeof usePreviewLifecycle>[0]['status'],
        port: props.port,
        resolvedUrl: props.resolvedUrl,
        anchorRef,
        containerRef,
        projectId: 'p1',
        device: 'desktop',
      }),
    {
      initialProps: {
        status: 'running' as string | null,
        port: 3000 as number | null,
        resolvedUrl: 'http://localhost:3000' as string | null,
      },
      wrapper,
    },
  );
  await act(async () => {});
  vi.mocked(fakeHandle.destroy).mockReset();
  await act(async () => {
    rerender({ status: null, port: null, resolvedUrl: null });
  });
  // Without the destroy the native webview stays composited over the app.
  expect(fakeHandle.destroy).toHaveBeenCalled();
});
