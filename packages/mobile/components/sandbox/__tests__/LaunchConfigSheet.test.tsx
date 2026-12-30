import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Play: Icon, Square: Icon, RotateCcw: Icon };
});
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetFlatList: ({
    data,
    renderItem,
    keyExtractor,
    testID,
    ListFooterComponent,
  }: {
    data: unknown[];
    renderItem: (arg: { item: unknown }) => React.ReactNode;
    keyExtractor: (item: unknown, index: number) => string;
    testID?: string;
    ListFooterComponent?: React.ReactNode;
  }) =>
    React.createElement(
      'div',
      { 'data-testid': testID },
      data.map((item, i) => React.createElement(React.Fragment, { key: keyExtractor(item, i) }, renderItem({ item }))),
      ListFooterComponent,
    ),
}));
vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children, testID }: { visible: boolean; children?: React.ReactNode; testID?: string }) =>
    visible ? React.createElement('div', { 'data-testid': testID }, children) : null,
  SheetTitle: ({ title, testID }: { title: string; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, title),
}));
vi.mock('../../ui/group', () => ({ Divider: () => React.createElement('hr') }));

import { LaunchConfigSheet } from '../LaunchConfigSheet';
import { useSandboxStore } from '../../../store/sandbox';

const CONFIGS = [
  { name: 'web', command: 'pnpm start', preview: false },
  { name: 'api', command: 'pnpm dev:api', preview: false },
];

function resetStore() {
  useSandboxStore.setState({
    processStatuses: new Map(),
    logs: new Map(),
    tunnelUrls: new Map(),
    consoleVisible: false,
  });
}

describe('LaunchConfigSheet', () => {
  beforeEach(() => {
    resetStore();
  });

  it('fires onRun with the config name when a stopped row is pressed', () => {
    const onRun = vi.fn();
    const { getByTestId } = render(
      <LaunchConfigSheet
        scope="p1"
        configs={CONFIGS}
        visible
        onClose={vi.fn()}
        onRun={onRun}
        onStop={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    fireEvent.click(getByTestId('launch-config-run-web'));
    expect(onRun).toHaveBeenCalledWith('web');
  });

  it('fires onStop with the config name when a running row is pressed', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    const onStop = vi.fn();
    const { getByTestId } = render(
      <LaunchConfigSheet
        scope="p1"
        configs={CONFIGS}
        visible
        onClose={vi.fn()}
        onRun={vi.fn()}
        onStop={onStop}
        onRestart={vi.fn()}
      />,
    );
    fireEvent.click(getByTestId('launch-config-stop-web'));
    expect(onStop).toHaveBeenCalledWith('web');
  });

  it('fires onRestart with the config name when a running row is pressed', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    const onRestart = vi.fn();
    const { getByTestId } = render(
      <LaunchConfigSheet
        scope="p1"
        configs={CONFIGS}
        visible
        onClose={vi.fn()}
        onRun={vi.fn()}
        onStop={vi.fn()}
        onRestart={onRestart}
      />,
    );
    fireEvent.click(getByTestId('launch-config-restart-web'));
    expect(onRestart).toHaveBeenCalledWith('web');
  });

  it('offers only Stop for a running server without a config', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    const configs = [{ name: 'web', command: '', preview: false, unlisted: true }];
    const actions = { onClose: vi.fn(), onRun: vi.fn(), onStop: vi.fn(), onRestart: vi.fn() };
    const { getByTestId, queryByTestId } = render(
      <LaunchConfigSheet scope="p1" configs={configs} visible {...actions} />,
    );
    expect(getByTestId('launch-config-stop-web')).toBeTruthy();
    expect(queryByTestId('launch-config-restart-web')).toBeNull();
  });

  it('does not render a run button for a running row', () => {
    useSandboxStore.getState().setProcessStatus('p1', 'web', 'running');
    const { queryByTestId } = render(
      <LaunchConfigSheet
        scope="p1"
        configs={CONFIGS}
        visible
        onClose={vi.fn()}
        onRun={vi.fn()}
        onStop={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    expect(queryByTestId('launch-config-run-web')).toBeNull();
  });

  it('offers the scripts it leaves out below the list', () => {
    const onMore = vi.fn();
    const actions = { onClose: vi.fn(), onRun: vi.fn(), onStop: vi.fn(), onRestart: vi.fn() };
    const { getByText } = render(
      <LaunchConfigSheet scope="p1" configs={CONFIGS} visible more="All 14 scripts…" onMore={onMore} {...actions} />,
    );
    fireEvent.click(getByText('All 14 scripts…'));
    expect(onMore).toHaveBeenCalledOnce();
  });
});
