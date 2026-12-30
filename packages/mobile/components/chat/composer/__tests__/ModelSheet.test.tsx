import { describe, it, expect, vi } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import React, { useState } from 'react';

vi.mock('react-native', async (original) => ({
  ...(await original<object>()),
  Switch: ({ value }: { value: boolean }) => <input type="checkbox" checked={value} readOnly />,
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: Icon, Lock: Icon, ChevronRight: Icon };
});

import { ModelSheetBody } from '../ModelSheet';
import type { LaidOut } from '../../../../vitest.rn-mock';
import type { Panned } from '../../../../vitest.gesture-mock';
import type { ComposerConfig } from '../useComposerConfig';
import type { CatalogModel, CatalogProvider } from '../config-data';

function Browsable({ config }: { config: ComposerConfig }) {
  const [browsingId, setBrowsingId] = useState<string>();
  return (
    <ModelSheetBody
      config={config}
      onNavigate={vi.fn()}
      browsingId={browsingId}
      onBrowse={setBrowsingId}
      testID="model-sheet"
    />
  );
}

const SONNET: CatalogModel = { id: 'sonnet', label: 'Sonnet', supportedEfforts: ['low', 'medium', 'high'] };
const OPUS: CatalogModel = { id: 'opus', label: 'Opus', supportedEfforts: ['low', 'medium', 'high'] };
const GPT_5_5: CatalogModel = { id: 'gpt-5.5', label: 'GPT-5.5', supportedEfforts: ['medium'] };

const ANTHROPIC: CatalogProvider = {
  id: 'anthropic',
  name: 'Anthropic',
  color: '#6b5bd6',
  planMode: false,
  models: [SONNET, OPUS],
};
const OPENAI: CatalogProvider = { id: 'openai', name: 'OpenAI', color: '#10a37f', planMode: false, models: [GPT_5_5] };

function baseConfig(overrides: Partial<ComposerConfig> = {}): ComposerConfig {
  return {
    providers: [ANTHROPIC, OPENAI],
    resolvedAdapterId: 'anthropic',
    providerColor: '#6b5bd6',
    modelId: 'opus',
    resolvedModelId: 'opus',
    modelLabel: 'Opus',
    effort: 'high',
    effortLabel: 'High',
    effortLocked: false,
    supportedEfforts: ['low', 'medium', 'high'],
    effortAdjustable: true,
    permissionMode: 'default',
    perm: { id: 'default', label: 'Interactive', note: 'Approve every action', tint: 'green' },
    planMode: false,
    planSupported: false,
    features: [],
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
    ...overrides,
  };
}

describe('ModelSheetBody', () => {
  it('renders only the active provider models', () => {
    const { getByTestId, queryByTestId, queryByText } = render(
      <ModelSheetBody config={baseConfig()} onNavigate={vi.fn()} testID="model-sheet" />,
    );

    expect(getByTestId('model-sheet-model-sonnet')).toBeTruthy();
    expect(getByTestId('model-sheet-model-opus')).toBeTruthy();
    expect(queryByTestId('model-sheet-model-gpt-5.5')).toBeNull();
    expect(queryByText('GPT-5.5')).toBeNull();
  });

  it('keeps the effort in one place under the list, and sends a tapped or dragged level once', () => {
    const config = baseConfig();
    const { getByTestId } = render(<ModelSheetBody config={config} onNavigate={vi.fn()} testID="model-sheet" />);
    fireEvent.click(getByTestId('model-sheet-effort-low'));
    expect(config.setEffort).toHaveBeenCalledExactlyOnceWith('low');

    const slider = getByTestId('model-sheet-effort') as LaidOut;
    act(() => slider.onLayout?.({ nativeEvent: { layout: { width: 336 } } }));
    const drag = (x: number) => ({ x, translationY: 0, velocityY: 0 });
    const pan = () => (slider.closest('[data-gesture]') as Panned).pan!;
    act(() => pan().onUpdate!(drag(20)));
    expect(config.setEffort).toHaveBeenCalledOnce();
    act(() => pan().onEnd!(drag(160)));
    expect(config.setEffort).toHaveBeenLastCalledWith('medium');
  });

  it.each([
    ['a model without levels', { supportedEfforts: [], effortAdjustable: false }, 'This model has no effort levels.'],
    ['a model not known yet', { effortAdjustable: false }, 'The model this session runs isn’t known yet.'],
  ])('says why there is no effort to change: %s', (_name, overrides, note) => {
    const { getByText, queryByTestId } = render(
      <ModelSheetBody config={baseConfig(overrides)} onNavigate={vi.fn()} testID="model-sheet" />,
    );
    expect(getByText(note)).toBeTruthy();
    expect(queryByTestId('model-sheet-effort')).toBeNull();
  });

  it('calls setProvider with the tapped provider id', () => {
    const setProvider = vi.fn();
    const { getByTestId } = render(
      <ModelSheetBody config={baseConfig({ setProvider })} onNavigate={vi.fn()} testID="model-sheet" />,
    );

    fireEvent.click(getByTestId('model-sheet-provider-openai'));

    expect(setProvider).toHaveBeenCalledTimes(1);
    expect(setProvider).toHaveBeenCalledWith('openai');
  });

  it('dims the inactive provider and shows the lock note when locked with more than one provider', () => {
    const { getByTestId } = render(
      <ModelSheetBody config={baseConfig({ providerLocked: true })} onNavigate={vi.fn()} testID="model-sheet" />,
    );

    expect(getByTestId('model-sheet-provider-locked').textContent).toBe(
      'Locked for this session — start a new session to switch providers.',
    );
    expect(getByTestId('model-sheet-provider-openai').style.opacity).toBe('0.4');
    expect(getByTestId('model-sheet-provider-anthropic').style.opacity).toBe('1');
  });

  it('shows no lock note when locked but there is only one provider', () => {
    const single = baseConfig({ providers: [ANTHROPIC], providerLocked: true });
    const { queryByTestId } = render(<ModelSheetBody config={single} onNavigate={vi.fn()} testID="model-sheet" />);

    expect(queryByTestId('model-sheet-provider-locked')).toBeNull();
  });

  it('shows the daemon-given reason instead of the generic lock copy when a switch is refused right now', () => {
    const { getByTestId } = render(
      <ModelSheetBody
        config={baseConfig({
          providerLocked: true,
          providerLockNote: 'Wait for the current turn to finish or interrupt it',
        })}
        onNavigate={vi.fn()}
        testID="model-sheet"
      />,
    );

    expect(getByTestId('model-sheet-provider-locked').textContent).toBe(
      'Wait for the current turn to finish or interrupt it',
    );
  });

  describe('a chat with history that can switch provider', () => {
    const switchable = (overrides: Partial<ComposerConfig> = {}) =>
      baseConfig({ providerSwitchable: true, ...overrides });

    it('lets the other provider tab browse its catalog without switching', () => {
      const config = switchable();
      const { getByTestId, queryByTestId } = render(<Browsable config={config} />);

      fireEvent.click(getByTestId('model-sheet-provider-openai'));

      expect(getByTestId('model-sheet-model-gpt-5.5')).toBeTruthy();
      expect(queryByTestId('model-sheet-model-opus')).toBeNull();
      expect(config.setProvider).not.toHaveBeenCalled();
      expect(config.switchProvider).not.toHaveBeenCalled();
    });

    it('switches when a model of the other provider is picked', () => {
      const config = switchable();
      const { getByTestId } = render(<Browsable config={config} />);

      fireEvent.click(getByTestId('model-sheet-provider-openai'));
      fireEvent.click(getByTestId('model-sheet-model-gpt-5.5'));

      expect(config.switchProvider).toHaveBeenCalledWith('openai', 'gpt-5.5');
      expect(config.setModel).not.toHaveBeenCalled();
    });

    it('still changes the model in place within the current provider', () => {
      const config = switchable();
      const { getByTestId } = render(<Browsable config={config} />);

      fireEvent.click(getByTestId('model-sheet-model-sonnet'));

      expect(config.setModel).toHaveBeenCalledWith('anthropic', 'sonnet');
      expect(config.switchProvider).not.toHaveBeenCalled();
    });

    it('explains that the new provider gets the history with the next message', () => {
      const { getByTestId } = render(
        <ModelSheetBody config={switchable()} onNavigate={vi.fn()} testID="model-sheet" />,
      );

      expect(getByTestId('model-sheet-provider-switch-note').textContent).toBe(
        'Switching keeps this session. The new provider gets its history with your next message.',
      );
    });
  });
});

it('offers Plan mode only on supported providers', () => {
  const config = baseConfig();
  const sheet = () => <ModelSheetBody config={config} onNavigate={vi.fn()} />;
  const view = render(sheet());
  expect(view.queryByText('Plan mode')).toBeNull();
  view.rerender(<ModelSheetBody config={{ ...config, planSupported: true }} onNavigate={vi.fn()} />);
  fireEvent.click(view.getByText('Plan mode'));
  expect(config.togglePlan).toHaveBeenCalledOnce();
});
