// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useLayoutStore } from '@/store/layout';
import { useWorkspaceSlide } from '@/store/workspace-slide';
import { computePreviewVisible, usePreviewVisibility } from '../use-preview-visibility';
import { fakePreviewHandle } from '@/features/preview/__tests__/fake-preview-handle';

const shown = { isActiveTab: true, surfaceVisible: true, overlayMounted: false, sliding: false, occluded: false };

it.each([
  ['shown', {}, true],
  ['on an inactive tab', { isActiveTab: false }, false],
  ['on a hidden surface', { surfaceVisible: false }, false],
  ['under its own overlay', { overlayMounted: true }, false],
  ['under another overlay', { occluded: true }, false],
  ['on a sliding panel', { sliding: true }, false],
])('a webview %s %j is visible: %s', (_name, state, visible) => {
  expect(computePreviewVisible({ ...shown, ...state })).toBe(visible);
});

it('hides a recreated webview again, though nothing else changed', () => {
  const [first, second] = [fakePreviewHandle().handle, fakePreviewHandle().handle];
  const { rerender } = renderHook(({ handle }) => usePreviewVisibility(handle, true, true), {
    initialProps: { handle: first },
  });
  expect(first.setVisible).toHaveBeenLastCalledWith(false);
  rerender({ handle: second });
  expect(second.setVisible).toHaveBeenLastCalledWith(false);
});

it('is in its new place before it shows again after the panel slid', () => {
  useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} } });
  useWorkspaceSlide.setState({ sliding: true });
  const { handle } = fakePreviewHandle();
  renderHook(() => usePreviewVisibility(handle, true, false));
  expect(handle.setVisible).toHaveBeenLastCalledWith(false);
  const calls: string[] = [];
  handle.refit.mockImplementation(() => void calls.push('refit'));
  handle.setVisible.mockImplementation((visible) => void calls.push(`visible: ${visible}`));
  act(() => useWorkspaceSlide.setState({ sliding: false }));
  expect(calls).toEqual(['refit', 'visible: true']);
});
