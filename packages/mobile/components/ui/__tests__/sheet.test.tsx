import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 0, left: 0, right: 0 }),
}));

import { sheetMotion } from '../../../vitest.gorhom-mock';
import { Sheet } from '../sheet';

describe('a sheet that is still sliding in', () => {
  const onClose = vi.fn();
  const pressed = vi.fn();
  const PARTS = ['header', 'row', 'overlay'];
  const button = (part: string) => <button data-testid={part} onClick={() => pressed(part)} />;
  const sheet = (visible: boolean, scroll: boolean) => (
    <Sheet visible={visible} onClose={onClose} scroll={scroll} header={button('header')} overlay={button('overlay')}>
      {button('row')}
    </Sheet>
  );
  const touchAll = () => [...PARTS, 'bottomsheet-backdrop'].forEach((id) => fireEvent.click(screen.getByTestId(id)));
  const expectDead = () => {
    touchAll();
    expect(pressed).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  };
  const expectLive = () => {
    touchAll();
    expect(pressed.mock.calls.flat()).toEqual(PARTS);
    expect(onClose).toHaveBeenCalledOnce();
    vi.clearAllMocks();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    sheetMotion.held = true;
  });
  afterEach(() => {
    vi.useRealTimers();
    sheetMotion.held = false;
    sheetMotion.moving.clear();
  });

  it.each([
    ['a scrolling', true],
    ['a plain', false],
  ])('%s sheet ignores touches until it comes to rest, on every opening', (_name, scroll) => {
    const { rerender } = render(sheet(true, scroll));
    for (let opening = 1; opening <= 2; opening += 1) {
      expectDead();
      act(() => sheetMotion.arrive());
      expectLive();
      rerender(sheet(false, scroll));
      rerender(sheet(true, scroll));
    }
  });

  it('takes touches after a short time when it never reports its arrival', () => {
    render(sheet(true, true));
    expectDead();
    act(() => void vi.advanceTimersByTime(500));
    expectLive();
  });
});

describe('Sheet', () => {
  it('presents nothing while closed', () => {
    const { queryByTestId } = render(
      <Sheet visible={false} onClose={() => {}}>
        <span>content</span>
      </Sheet>,
    );
    expect(queryByTestId('bottomsheet')).toBeNull();
    expect(queryByTestId('sheet')).toBeNull();
  });

  it('presents the sheet open (index 0) while visible', () => {
    const { getByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    expect(getByTestId('bottomsheet').getAttribute('data-index')).toBe('0');
    expect(getByTestId('my-sheet')).toBeTruthy();
  });

  it('still presents after mounting closed — never dismisses a modal it did not open', () => {
    const { rerender, getByTestId } = render(
      <Sheet visible={false} onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    rerender(
      <Sheet visible onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    expect(getByTestId('my-sheet')).toBeTruthy();
  });

  it('dismisses the presented sheet when visible flips back to false', () => {
    const { rerender, queryByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    rerender(
      <Sheet visible={false} onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    expect(queryByTestId('my-sheet')).toBeNull();
  });

  it('sizes dynamically by default, capped at the window height minus the top inset and handle', () => {
    const { getByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet">
        <span>content</span>
      </Sheet>,
    );
    const modal = getByTestId('bottomsheet');
    expect(modal.getAttribute('data-dynamic-sizing')).toBe('true');
    expect(modal.getAttribute('data-max-dynamic-content-size')).toBe(String(844 - 47 - 56));
    expect(modal.getAttribute('data-snap-points')).toBeNull();
  });

  it('scroll mode renders the header as the sticky first child of the scroll root, no BottomSheetView', () => {
    const { getByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet" scroll header={<span data-testid="hdr">Title</span>}>
        <span data-testid="body">content</span>
      </Sheet>,
    );
    const root = getByTestId('my-sheet');
    expect(root.getAttribute('data-sticky')).toBe(JSON.stringify([0]));
    expect(root.firstElementChild?.contains(getByTestId('hdr'))).toBe(true);
    expect(root.lastElementChild?.contains(getByTestId('body'))).toBe(true);
  });

  it('renders overlay outside the sheet body', () => {
    const { getByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet" scroll overlay={<span data-testid="ov">Menu</span>}>
        <span>content</span>
      </Sheet>,
    );
    const root = getByTestId('my-sheet');
    const overlay = getByTestId('ov');
    expect(root.contains(overlay)).toBe(false);
  });

  it('fixedHeight disables dynamic sizing and uses a single snap point', () => {
    const { getByTestId } = render(
      <Sheet visible onClose={() => {}} testID="my-sheet" fixedHeight={360}>
        <span>content</span>
      </Sheet>,
    );
    const modal = getByTestId('bottomsheet');
    expect(modal.getAttribute('data-dynamic-sizing')).toBe('false');
    expect(modal.getAttribute('data-snap-points')).toBe(JSON.stringify([360]));
    expect(modal.getAttribute('data-max-dynamic-content-size')).toBeNull();
  });
});
