import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { X: Icon, ChevronLeft: Icon, ChevronRight: Icon, Check: Icon };
});
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Switch = ({ accessible, value }: { accessible?: boolean; value: boolean }) => (
    <input role="switch" aria-hidden={accessible === false} type="checkbox" checked={value} readOnly />
  );
  return { ...actual, Switch };
});

import { ComposerSheets } from '../ComposerSheets';
import type { ComposerConfig } from '../useComposerConfig';

const CONFIG: ComposerConfig = {
  providers: [
    {
      id: 'anthropic',
      name: 'Anthropic',
      color: '#6b5bd6',
      planMode: false,
      models: [{ id: 'sonnet', label: 'Sonnet', supportedEfforts: [] }],
    },
  ],
  resolvedAdapterId: 'anthropic',
  providerColor: '#6b5bd6',
  modelId: 'sonnet',
  resolvedModelId: 'sonnet',
  modelLabel: 'Sonnet',
  effort: null,
  effortLabel: null,
  effortLocked: false,
  supportedEfforts: [],
  effortAdjustable: false,
  permissionMode: 'default',
  perm: { id: 'default', label: 'Interactive', note: 'Approve every action', tint: 'green' },
  planMode: false,
  planSupported: false,
  features: [{ key: 'fast', label: 'Fast mode', note: 'Skips extended reasoning', on: false }],
  providerLocked: false,
  providerLockNote: null,
  providerSwitchable: false,
  setModel: vi.fn(),
  setProvider: vi.fn(),
  switchProvider: vi.fn(),
  setEffort: vi.fn(),
  setPermission: vi.fn(),
  setFeature: vi.fn(),
  togglePlan: vi.fn(),
};

describe('ComposerSheets', () => {
  it('drills model → features → back → perm, swapping header and body without remounting the modal', () => {
    const { getByTestId, getByText, queryByText, getByRole } = render(
      <ComposerSheets config={CONFIG} active="model" onClose={vi.fn()} />,
    );
    const modal = getByTestId('bottomsheet');

    expect(getByText('Select model')).toBeTruthy();
    expect(getByTestId('composer-sheet-model-features-row')).toBeTruthy();

    fireEvent.click(getByTestId('composer-sheet-model-features-row'));
    expect(getByTestId('bottomsheet')).toBe(modal);
    expect(getByText('Features')).toBeTruthy();
    expect(getByRole('switch')).toHaveAccessibleName(/Fast mode/);
    fireEvent.click(getByText('Skips extended reasoning'));
    expect(CONFIG.setFeature).toHaveBeenCalledExactlyOnceWith('fast', true);
    expect(queryByText('Select model')).toBeNull();

    fireEvent.click(getByTestId('composer-sheet-features-back'));
    expect(getByTestId('bottomsheet')).toBe(modal);
    expect(getByText('Select model')).toBeTruthy();

    fireEvent.click(getByTestId('composer-sheet-model-perm-row'));
    expect(getByTestId('bottomsheet')).toBe(modal);
    expect(getByText('Permission mode')).toBeTruthy();
    expect(getByTestId('composer-sheet-perm-mode-default')).toBeTruthy();
  });

  it('closes via the model title, not a back button', () => {
    const onClose = vi.fn();
    const { getByTestId } = render(<ComposerSheets config={CONFIG} active="model" onClose={onClose} />);
    fireEvent.click(getByTestId('composer-sheet-model-title-close'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the models behind the newest ones', () => {
  const named = (id: string, label: string, rest: object = {}) => ({ id, label, supportedEfforts: [], ...rest });
  const models = [
    named('default', 'Use Claude Code’s setting', { description: 'Let Claude Code choose the model.' }),
    named('opus-5-5', 'Opus 5.5'),
    named('opus', 'Opus 5.5 (1M)', { description: 'Opus 5.5 with 1M context · Most capable for hard work' }),
    named('opus-5', 'Opus 5'),
    named('opus-4-10', 'Opus 4.10', { isOlder: true }),
    named('haiku-4-5', 'Haiku 4.5'),
    named('haiku-5-5', 'Haiku 5.5'),
    named('proxied', 'Kimi K3', { group: 'CLIProxyAPI' }),
    named('opus-4-6', 'Opus 4.6', { isOlder: true }),
    named('opus-4-5', 'Opus 4.5', { isOlder: true }),
    named('sonnet-4-5', 'Sonnet 4.5', { isOlder: true }),
    named('opus-4-1', 'Opus 4.1', { isOlder: true }),
    named('sonnet-4-6', 'Sonnet 4.6', { isOlder: true }),
  ];
  const catalog = (id: string, name: string) => ({ id, name, color: '#6b5bd6', planMode: false, models });
  const config = {
    ...CONFIG,
    providers: [catalog('anthropic', 'Anthropic'), catalog('other', 'Other')],
    resolvedModelId: 'opus-4-6',
    providerSwitchable: true,
  };
  const listed = (root: HTMLElement) =>
    [...root.querySelectorAll('[data-testid*="-model-model-"]')].map((row) => row.getAttribute('aria-label'));

  it('shows the newest of each kind and the one in use, and says what a kind is good for', () => {
    const { container, getByText } = render(<ComposerSheets config={config} active="model" onClose={vi.fn()} />);
    expect(listed(container)).toEqual(['Opus 5.5, Most capable for hard work', 'Haiku 5.5', 'Opus 4.6']);
    expect(getByText('10')).toBeTruthy();
  });

  it('switches to a model found behind them with the first tap or Go, and shows the newest again', () => {
    const switchProvider = vi.fn();
    const view = render(<ComposerSheets config={{ ...config, switchProvider }} active="model" onClose={vi.fn()} />);
    fireEvent.click(view.getByTestId('composer-sheet-model-provider-other'));
    fireEvent.click(view.getByTestId('composer-sheet-model-more-row'));
    const input = view.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'us 4.1' } });
    expect(listed(view.container)).toEqual(['Opus 4.10', 'Opus 4.1']);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(switchProvider).toHaveBeenCalledExactlyOnceWith('other', 'opus-4-10');
    expect(view.getByText('Select model')).toBeTruthy();
  });
});
