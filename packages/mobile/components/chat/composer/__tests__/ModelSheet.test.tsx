import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';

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
import type { ComposerConfig } from '../useComposerConfig';
import type { CatalogModel, CatalogProvider } from '../config-data';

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
    effortForModel: (model) =>
      model.id === 'opus' || model.id === 'sonnet' ? { value: 'high', label: 'High', locked: false } : null,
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
  it('switches provider with the first matching model on Go', () => {
    const models = Array.from({ length: 9 }, (_, i) => ({ ...GPT_5_5, id: String(i), label: 'Model ' + i }));
    const config = baseConfig({ providerSwitchable: true, providers: [ANTHROPIC, { ...OPENAI, models }] });
    const view = render(<ModelSheetBody config={config} onNavigate={vi.fn()} />);
    fireEvent.click(view.getByTestId('model-sheet-provider-openai'));
    const input = view.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'el 6' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(config.switchProvider).toHaveBeenCalledExactlyOnceWith('openai', '6');
  });

  it('renders only the active provider models', () => {
    const { getByTestId, queryByTestId, queryByText } = render(
      <ModelSheetBody config={baseConfig()} onNavigate={vi.fn()} testID="model-sheet" />,
    );

    expect(getByTestId('model-sheet-model-sonnet')).toBeTruthy();
    expect(getByTestId('model-sheet-model-opus')).toBeTruthy();
    expect(queryByTestId('model-sheet-model-gpt-5.5')).toBeNull();
    expect(queryByText('GPT-5.5')).toBeNull();
  });

  it('shows the effort pill only under the selected model, never inline on another row', () => {
    const { getByTestId, queryByTestId } = render(
      <ModelSheetBody config={baseConfig()} onNavigate={vi.fn()} testID="model-sheet" />,
    );

    const pill = getByTestId('model-sheet-model-opus-effort-high');
    expect(pill.textContent).toBe('High');
    expect(queryByTestId('model-sheet-model-sonnet-effort-high')).toBeNull();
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
      const { getByTestId, queryByTestId } = render(
        <ModelSheetBody config={config} onNavigate={vi.fn()} testID="model-sheet" />,
      );

      fireEvent.click(getByTestId('model-sheet-provider-openai'));

      expect(getByTestId('model-sheet-model-gpt-5.5')).toBeTruthy();
      expect(queryByTestId('model-sheet-model-opus')).toBeNull();
      expect(config.setProvider).not.toHaveBeenCalled();
      expect(config.switchProvider).not.toHaveBeenCalled();
    });

    it('switches when a model of the other provider is picked', () => {
      const config = switchable();
      const { getByTestId } = render(<ModelSheetBody config={config} onNavigate={vi.fn()} testID="model-sheet" />);

      fireEvent.click(getByTestId('model-sheet-provider-openai'));
      fireEvent.click(getByTestId('model-sheet-model-gpt-5.5'));

      expect(config.switchProvider).toHaveBeenCalledWith('openai', 'gpt-5.5');
      expect(config.setModel).not.toHaveBeenCalled();
    });

    it('still changes the model in place within the current provider', () => {
      const config = switchable();
      const { getByTestId } = render(<ModelSheetBody config={config} onNavigate={vi.fn()} testID="model-sheet" />);

      fireEvent.click(getByTestId('model-sheet-model-sonnet'));

      expect(config.setModel).toHaveBeenCalledWith('anthropic', 'sonnet');
      expect(config.switchProvider).not.toHaveBeenCalled();
    });

    it('explains that the new provider gets the history with the next message', () => {
      const { getByTestId } = render(
        <ModelSheetBody config={switchable()} onNavigate={vi.fn()} testID="model-sheet" />,
      );

      expect(getByTestId('model-sheet-provider-switch-note').textContent).toBe(
        'Switching keeps this chat. The new provider gets its history with your next message.',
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
