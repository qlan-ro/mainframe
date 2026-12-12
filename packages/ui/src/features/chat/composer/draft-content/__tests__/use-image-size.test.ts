// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useImageSize } from '../use-image-size';

afterEach(() => vi.unstubAllGlobals());

it('never shows one image’s size for another', () => {
  let loaded = () => {};
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 10;
      naturalHeight = 20;
      set onload(listener: () => void) {
        loaded = listener;
      }
    },
  );
  const { result, rerender } = renderHook(({ src }) => useImageSize(src), { initialProps: { src: 'blob:a' } });
  act(() => loaded());
  expect(result.current).toBe('10×20');
  rerender({ src: 'blob:b' });
  expect(result.current).toBeUndefined();
});
