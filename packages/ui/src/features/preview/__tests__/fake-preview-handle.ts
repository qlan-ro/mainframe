import { vi } from 'vitest';
import type { InspectResult, PreviewHandle, Region, RegionSelectResult } from '@qlan-ro/mainframe-types';

/** A native webview handle; `page` is the webview's side: what it reports back to the app. */
export function fakePreviewHandle(compositesAboveDom = true) {
  const page = {
    navigated: (_url: string) => {},
    inspected: (_result: InspectResult) => {},
    regionPicked: (_result: RegionSelectResult) => {},
  };
  const subscribe = <K extends keyof typeof page>(event: K) =>
    vi.fn((callback: (typeof page)[K]) => {
      page[event] = callback;
      return () => {};
    });
  const handle = {
    compositesAboveDom,
    setVisible: vi.fn((_visible: boolean) => {}),
    navigate: vi.fn(async (_url: string) => {}),
    goHistory: vi.fn(async (_direction: -1 | 1) => {}),
    capture: vi.fn(async (_region?: Region) => new Uint8Array([137, 80, 78, 71])),
    clearCache: vi.fn(async () => {}),
    startInspect: vi.fn(async () => {}),
    cancelInspect: vi.fn(async () => {}),
    onInspect: subscribe('inspected'),
    startRegionSelect: vi.fn(async () => {}),
    cancelRegionSelect: vi.fn(async () => {}),
    onRegionSelect: subscribe('regionPicked'),
    onNavigate: subscribe('navigated'),
    refit: vi.fn(() => {}),
    reanchor: vi.fn((_element: HTMLElement) => {}),
    setDevice: vi.fn(),
    destroy: vi.fn(),
  } satisfies PreviewHandle;
  return { handle, page };
}
