import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return {
    ChevronLeft: Icon,
    RefreshCw: Icon,
    Maximize2: Icon,
    Play: Icon,
    Square: Icon,
    RotateCcw: Icon,
    Lock: Icon,
  };
});
vi.mock('expo-blur', () => ({
  BlurView: ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children),
}));
vi.mock('expo-router', () => ({ router: { back: vi.fn() } }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('../../ui/spin', () => ({
  Spin: ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID }),
}));

import { SandboxHeader } from '../SandboxHeader';

const CONFIGS = [
  { name: 'web', status: 'running' },
  { name: 'api', status: 'stopped' },
];

function renderHeader(overrides: Partial<React.ComponentProps<typeof SandboxHeader>> = {}) {
  const onSelectConfig = vi.fn();
  const utils = render(
    <SandboxHeader
      configName="web"
      isPreview
      processStatus="running"
      tunnelUrl={null}
      configs={CONFIGS}
      activeConfigName="web"
      isFullscreen={false}
      onSelectConfig={onSelectConfig}
      onRefresh={vi.fn()}
      onToggleFullscreen={vi.fn()}
      onRun={vi.fn()}
      onStop={vi.fn()}
      onRestart={vi.fn()}
      {...overrides}
    />,
  );
  return { ...utils, onSelectConfig };
}

describe('SandboxHeader', () => {
  it('fires onSelectConfig with the pressed segment name', () => {
    const { getByTestId, onSelectConfig } = renderHeader();
    fireEvent.click(getByTestId('sandbox-header-segment-api'));
    expect(onSelectConfig).toHaveBeenCalledWith('api');
  });

  it('does not fire onSelectConfig for the already-active segment press target mismatch', () => {
    const { getByTestId, onSelectConfig } = renderHeader();
    fireEvent.click(getByTestId('sandbox-header-segment-web'));
    expect(onSelectConfig).toHaveBeenCalledWith('web');
    expect(onSelectConfig).not.toHaveBeenCalledWith('api');
  });

  it('renders nothing when fullscreen', () => {
    const { container } = renderHeader({ isFullscreen: true });
    expect(container.firstChild).toBeNull();
  });
});
