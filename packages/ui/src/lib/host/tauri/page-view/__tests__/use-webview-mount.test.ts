// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { useWebviewMount } from '../use-webview-mount';
import { fakePreviewHandle } from '@/features/preview/__tests__/fake-preview-handle';

afterEach(resetHostForTesting);

it('mounts in the body wrapper while there is no inner frame, and hands back the webview until its URL goes', () => {
  const { handle } = fakePreviewHandle();
  const host = new FakeHostBridge();
  host.preview.mount = vi.fn(() => handle);
  setHostForTesting(host);
  const container = { current: document.createElement('div') };
  const { result, rerender } = renderHook(
    ({ url }) => useWebviewMount({ url, anchorRef: { current: null }, containerRef: container, device: 'desktop' }),
    { initialProps: { url: null as string | null } },
  );
  expect(result.current).toBeNull();
  rerender({ url: 'http://localhost:3000' });
  expect(host.preview.mount).toHaveBeenCalledWith(container.current, 'http://localhost:3000', expect.anything());
  expect(result.current).toBe(handle);
  rerender({ url: null });
  expect(handle.destroy).toHaveBeenCalledTimes(1);
  expect(result.current).toBeNull();
});
