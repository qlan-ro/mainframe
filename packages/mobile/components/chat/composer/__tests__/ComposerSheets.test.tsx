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
  effortForModel: () => null,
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
