import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { FolderOpen: Icon, ChevronRight: Icon };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Pressable = ({
    children,
    testID,
    onPress,
  }: {
    children?: React.ReactNode;
    testID?: string;
    onPress?: () => void;
  }) => React.createElement('button', { 'data-testid': testID, onClick: onPress }, children);
  return { ...actual, Pressable };
});
vi.mock('react-native-reanimated', () => ({
  default: { View: 'div' },
  useSharedValue: (v: number) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withTiming: (v: number) => v,
}));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({
    visible,
    header,
    overlay,
    children,
    testID,
  }: {
    visible: boolean;
    header?: React.ReactNode;
    overlay?: React.ReactNode;
    children?: React.ReactNode;
    testID?: string;
  }) => (visible ? React.createElement('div', { 'data-testid': testID }, header, children, overlay) : null),
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));

import { NewSessionSheet } from '../NewSessionSheet';

const PROJECTS = [
  { id: 'p1', name: 'mainframe', path: '/home/example/mainframe' },
  { id: 'p2', name: 'mobile', path: '/home/example/mobile' },
];

describe('NewSessionSheet search', () => {
  it('filters only above eight projects and opens the first match on Go', () => {
    const onSelect = vi.fn();
    const projects = Array.from({ length: 9 }, (_, i) => ({
      id: String(i),
      name: i < 7 ? 'Home' + i : 'Studio' + i,
      path: '/work/' + i,
    }));
    const sheet = (count: number) => (
      <NewSessionSheet visible onClose={vi.fn()} projects={projects.slice(0, count)} onSelect={onSelect} />
    );
    const view = render(sheet(8));
    expect(view.queryByRole('textbox')).toBeNull();
    view.rerender(sheet(9));
    const input = view.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'xyz' } });
    expect(view.getByText('No projects found')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'UDI' } });
    expect(view.queryByText('Home1')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('7');
  });
});

describe('NewSessionSheet', () => {
  it('renders one row per project', () => {
    const { getByTestId } = render(
      <NewSessionSheet visible onClose={vi.fn()} projects={PROJECTS} onSelect={vi.fn()} />,
    );
    expect(getByTestId('new-session-sheet-project-p1').textContent).toContain('mainframe');
    expect(getByTestId('new-session-sheet-project-p1').textContent).toContain('/home/example/mainframe');
    expect(getByTestId('new-session-sheet-project-p2').textContent).toContain('mobile');
    expect(getByTestId('new-session-sheet-project-p2').textContent).toContain('/home/example/mobile');
  });

  it('fires onSelect with the pressed project id', () => {
    const onSelect = vi.fn();
    const { getByTestId } = render(
      <NewSessionSheet visible onClose={vi.fn()} projects={PROJECTS} onSelect={onSelect} />,
    );
    fireEvent.click(getByTestId('new-session-sheet-project-p2'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith('p2');
  });

  it('has no Start Session button', () => {
    const { queryByTestId } = render(
      <NewSessionSheet visible onClose={vi.fn()} projects={PROJECTS} onSelect={vi.fn()} />,
    );
    expect(queryByTestId('new-session-sheet-start')).toBeNull();
  });

  it('does not render when not visible', () => {
    const { queryByTestId } = render(
      <NewSessionSheet visible={false} onClose={vi.fn()} projects={PROJECTS} onSelect={vi.fn()} />,
    );
    expect(queryByTestId('new-session-sheet')).toBeNull();
  });
});
