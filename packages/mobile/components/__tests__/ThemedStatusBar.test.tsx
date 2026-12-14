import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen as rendered } from '@testing-library/react';
import { StatusBar } from 'react-native';
import { AppState } from '../../vitest.rn-mock';

const { theme, modal } = vi.hoisted(() => ({
  theme: { value: 'light' },
  modal: { show: undefined as (() => void) | undefined, props: {} as Record<string, unknown> },
}));
// iOS reports a presented modal through onShow; the tests decide when presentation completes.
vi.mock('react-native', async (importOriginal) => {
  const native = await importOriginal<typeof import('react-native')>();
  type ModalProps = { visible?: boolean; onShow?: () => void; children?: ReactNode };
  const Modal = ({ visible, onShow, children, ...props }: ModalProps & Record<string, unknown>) => {
    modal.show = visible ? onShow : undefined;
    modal.props = props;
    return visible ? <div>{children}</div> : null;
  };
  return { ...native, Modal };
});
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: theme.value }) }));
vi.mock('../ui/spin', () => ({ Spin: () => null }));
vi.mock('../../hooks/useToolImage', () => ({
  useToolImage: () => ({ status: 'ready', src: 'data:image/png;base64,' }),
}));

import { ThemedStatusBar } from '../ThemedStatusBar';
import { ImageLightbox } from '../chat/ImageLightbox';

const photo = [{ mediaType: 'image/png', data: 'iVBORw0KGgo=' }];
const screen = (visible: boolean) => (
  <>
    <ThemedStatusBar />
    <ImageLightbox images={photo} initialIndex={0} visible={visible} onClose={() => {}} />
  </>
);

describe('ThemedStatusBar', () => {
  beforeEach(() => {
    theme.value = 'light';
    vi.restoreAllMocks();
  });

  it.each([
    { name: 'light theme gets dark icons', scheme: 'light', expected: 'dark-content' },
    { name: 'dark theme gets light icons', scheme: 'dark', expected: 'light-content' },
  ])('$name', ({ scheme, expected }) => {
    theme.value = scheme;
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    render(<ThemedStatusBar />);
    expect(setBarStyle).toHaveBeenLastCalledWith(expected, expect.any(Boolean));
  });

  it('follows a theme change', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    const { rerender } = render(<ThemedStatusBar />);
    theme.value = 'dark';
    rerender(<ThemedStatusBar />);
    expect(setBarStyle).toHaveBeenLastCalledWith('light-content', expect.any(Boolean));
  });

  it('re-applies the theme style when the app becomes active again, after native drift', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    render(<ThemedStatusBar />);
    setBarStyle.mockClear();
    act(() => AppState.emit('inactive'));
    expect(setBarStyle).not.toHaveBeenCalled();
    act(() => AppState.emit('active'));
    expect(setBarStyle).toHaveBeenCalledWith('dark-content', false);
  });

  it('stops listening after unmount', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    const { unmount } = render(<ThemedStatusBar />);
    unmount();
    setBarStyle.mockClear();
    act(() => AppState.emit('active'));
    expect(setBarStyle).not.toHaveBeenCalled();
  });

  it('turns the icons light over the image viewer only once it is presented, keeps them after the app returns, and restores the theme on dismiss', () => {
    const setBarStyle = vi.spyOn(StatusBar, 'setBarStyle');
    const { rerender } = render(screen(false));
    expect(setBarStyle).toHaveBeenLastCalledWith('dark-content', expect.any(Boolean));

    // iOS keeps the pre-modal style while JS still reports the style it captured at presentation.
    for (let open = 0; open < 2; open++) {
      setBarStyle.mockClear();
      rerender(screen(true));
      // iOS asks only a full-screen modal for the status bar; an over-full-screen one leaves it to the screen beneath.
      expect(modal.props).toMatchObject({ presentationStyle: 'fullScreen' });
      expect(modal.props.transparent).toBeFalsy();
      expect(getComputedStyle(rendered.getByTestId('mf-lightbox')).backgroundColor).toMatch(/^rgb\(/);
      expect(setBarStyle).not.toHaveBeenCalledWith('light-content', expect.anything());
      act(() => modal.show?.());
      expect(setBarStyle).toHaveBeenLastCalledWith('light-content', expect.any(Boolean));
      act(() => AppState.emit('active'));
      expect(setBarStyle).toHaveBeenLastCalledWith('light-content', false);

      rerender(screen(false));
      expect(setBarStyle).toHaveBeenLastCalledWith('dark-content', expect.any(Boolean));
    }
  });
});
