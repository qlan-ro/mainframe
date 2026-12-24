import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('expo-blur', () => ({ BlurView: () => null }));

const { pathMock } = vi.hoisted(() => ({ pathMock: { value: '/' } }));
vi.mock('expo-router', () => ({ usePathname: () => pathMock.value }));

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Modal = ({ visible, children, testID }: { visible?: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null;
  return { ...actual, Modal };
});

import { Menu } from '../menu';

describe('Menu', () => {
  it('does not render when not visible', () => {
    const { queryByTestId } = render(<Menu visible={false} onClose={() => {}} rows={[{ label: 'Rename' }]} />);
    expect(queryByTestId('menu')).toBeNull();
  });

  it('renders one row per entry', () => {
    const { getByTestId } = render(
      <Menu visible onClose={() => {}} rows={[{ label: 'Rename' }, { label: 'Duplicate' }, { label: 'Delete' }]} />,
    );
    expect(getByTestId('menu-row-Rename').textContent).toBe('Rename');
    expect(getByTestId('menu-row-Duplicate').textContent).toBe('Duplicate');
    expect(getByTestId('menu-row-Delete').textContent).toBe('Delete');
  });

  it('fires the row onPress and closes the menu when a row is pressed', () => {
    const onPress = vi.fn();
    const onClose = vi.fn();
    const { getByTestId } = render(<Menu visible onClose={onClose} rows={[{ label: 'Rename', onPress }]} />);
    fireEvent.click(getByTestId('menu-row-Rename'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves its rows to a screen reader, which stops at an accessible parent', () => {
    const { getByRole } = render(<Menu visible onClose={() => {}} rows={[{ label: 'Rename' }]} />);
    const row = getByRole('menuitem', { name: 'Rename' });
    const parents = [row.parentElement?.closest('button'), row.closest('[data-testid="menu-backdrop"]')];
    expect(parents.map((parent) => parent?.getAttribute('data-accessible'))).toEqual(['false', 'false']);
  });

  it('keeps the backdrop at 14% black', () => {
    const { getByTestId } = render(<Menu visible onClose={() => {}} rows={[]} />);
    expect(getByTestId('menu-backdrop').firstElementChild).toHaveStyle({
      backgroundColor: 'rgba(0, 0, 0, 0.14)',
    });
  });

  it('closes the menu when the backdrop is pressed', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<Menu visible onClose={onClose} rows={[{ label: 'Rename' }]} />);
    fireEvent.click(getByTestId('menu-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('marks a danger row with the danger text color', () => {
    const { getByTestId } = render(<Menu visible onClose={() => {}} rows={[{ label: 'Delete chat', danger: true }]} />);
    expect(getByTestId('menu-row-Delete chat').querySelector('span')?.className).toContain('text-mv-red');
  });

  it('gives a non-danger row the default text color', () => {
    const { getByTestId } = render(<Menu visible onClose={() => {}} rows={[{ label: 'Rename' }]} />);
    expect(getByTestId('menu-row-Rename').querySelector('span')?.className).toContain('text-mv-text');
  });

  it('renders separator rows without a pressable label', () => {
    const { getByTestId, queryByText } = render(
      <Menu visible onClose={() => {}} rows={[{ label: 'Rename' }, { label: '', sep: true }, { label: 'Delete' }]} />,
    );
    expect(getByTestId('menu-sep-1')).toBeTruthy();
    expect(queryByText('sep')).toBeNull();
  });

  it('closes when the route changes while open (survives programmatic navigation)', () => {
    pathMock.value = '/sessions';
    const onClose = vi.fn();
    const { rerender } = render(<Menu visible onClose={onClose} rows={[{ label: 'Rename' }]} />);
    expect(onClose).not.toHaveBeenCalled();

    pathMock.value = '/chat/abc';
    rerender(<Menu visible onClose={onClose} rows={[{ label: 'Rename' }]} />);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when the route is unchanged', () => {
    pathMock.value = '/sessions';
    const onClose = vi.fn();
    const { rerender } = render(<Menu visible onClose={onClose} rows={[{ label: 'Rename' }]} />);
    rerender(<Menu visible onClose={onClose} rows={[{ label: 'Rename' }]} />);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close on navigation when already hidden', () => {
    pathMock.value = '/sessions';
    const onClose = vi.fn();
    const { rerender } = render(<Menu visible={false} onClose={onClose} rows={[{ label: 'Rename' }]} />);
    pathMock.value = '/chat/abc';
    rerender(<Menu visible={false} onClose={onClose} rows={[{ label: 'Rename' }]} />);
    expect(onClose).not.toHaveBeenCalled();
  });
});
