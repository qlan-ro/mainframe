// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useLayoutStore } from '@/store/layout';
import { useWorkspaceSlide } from '@/store/workspace-slide';
import { computePreviewVisible, usePreviewVisibility } from '../use-preview-visibility';
import { fakePreviewHandle } from './fake-preview-handle';

const shown = { isActiveTab: true, surfaceVisible: true, overlayMounted: false, sliding: false, occluded: false };

it.each([
  ['shown', {}, true, true],
  ['on an inactive tab', { isActiveTab: false }, false, false],
  ['on a hidden surface', { surfaceVisible: false }, false, false],
  ['under its own overlay', { overlayMounted: true }, false, true],
  ['under another overlay', { occluded: true }, false, true],
  ['on a sliding panel', { sliding: true }, false, true],
])('a webview %s %j is visible above the DOM: %s, inside it: %s', (_name, state, aboveDom, inDom) => {
  expect(computePreviewVisible({ ...shown, ...state, compositesAboveDom: true })).toBe(aboveDom);
  expect(computePreviewVisible({ ...shown, ...state, compositesAboveDom: false })).toBe(inDom);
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
