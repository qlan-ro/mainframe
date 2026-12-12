import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chat } from './composer-config-rig';
import { renderHook, act } from '@testing-library/react';
import type { Chat, ProviderConfig } from '@qlan-ro/mainframe-types';
import { getCliDefaults } from '../../../../lib/api';
import { useChatsStore } from '../../../../store/chats';
import { useAdaptersStore, type ComposerAdapter } from '../../../../store/adapters';
import { useProviderSettingsStore } from '../../../../store/provider-settings';
import type { CatalogModel } from '../config-data';
import { useComposerConfig } from '../useComposerConfig';

describe('a chat that leaves its model or effort to the CLI', () => {
  const small = { id: 'small', label: 'Small', isDefault: true, supportedEfforts: ['low', 'medium'], defaultEffort: 'medium' }; // prettier-ignore
  const big = { id: 'big', label: 'Big', supportedEfforts: ['low', 'xhigh'], defaultEffort: 'low' };
  const show = (fields: Partial<Chat>) =>
    act(() => useChatsStore.setState({ chats: [{ ...chat, adapterId: 'codex', ...fields }] }));
  const settle = () => act(async () => {});

  beforeEach(() => {
    vi.mocked(getCliDefaults).mockReset();
    useProviderSettingsStore.setState({ settings: {} });
    useAdaptersStore.setState({
      adapters: [{ id: 'codex', name: 'Codex', models: [small, big] }] as unknown as ComposerAdapter[],
    });
  });

  it.each([
    ['inherits both', {}, { model: 'big', effort: 'xhigh' }, 'Big', 'Extra-high'],
    [
      'chose an effort only the CLI’s model supports',
      { effort: 'xhigh' },
      { model: 'big', effort: null },
      'Big',
      'Extra-high',
    ],
    ['chose the model', { model: 'small' }, { model: 'big', effort: 'low' }, 'Small', 'Low'],
    ['runs a model outside the catalog', {}, { model: 'private', effort: 'high' }, 'private', null],
  ] as const)('%s', async (_name, fields, cli, modelLabel, effortLabel) => {
    vi.mocked(getCliDefaults).mockResolvedValue(cli);
    show(fields);
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    expect(result.current.effortLabel).toBeNull();
    await settle();
    expect(result.current.modelLabel).toBe(modelLabel);
    expect(result.current.effortLabel).toBe(effortLabel);
    expect(getCliDefaults).toHaveBeenCalledWith('codex', 'proj-1', 'chat-1');
  });

  it.each(['codex', 'claude'])('keeps what a live %s session runs at when the settings change', async (adapterId) => {
    useAdaptersStore.setState({
      adapters: [{ id: adapterId, name: adapterId, models: [small, big] }] as unknown as ComposerAdapter[],
    });
    const provider = (config: ProviderConfig) =>
      act(() => useProviderSettingsStore.setState({ settings: { [adapterId]: config } }));
    const labels = () => [result.current.modelLabel, result.current.effortLabel];
    vi.mocked(getCliDefaults).mockResolvedValue({ model: 'big', effort: 'xhigh' });
    show({ adapterId, sessionEffort: 'xhigh' });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(labels()).toEqual(['Big', 'Extra-high']);

    provider({ defaultModel: 'small', defaultEffort: 'low' });
    await settle();
    expect(labels()).toEqual(['Big', 'Extra-high']);
    expect(result.current.resolvedModelId).toBe('big');
    expect(result.current.effortForModel(small as CatalogModel)?.value).toBe('low');

    act(() => useChatsStore.getState().applyChatSnapshot({ ...chat, adapterId }));
    expect(labels()).toEqual(['Small', 'Low']);
  });

  it.each([
    ['an effort it knows, while its model cannot be read', 'high', new Error('502'), 'High'],
    ['no effort while it cannot tell, whatever the settings say', null, { model: 'big', effort: null }, null],
  ] as const)('shows for a live session %s', async (_name, sessionEffort, cli, label) => {
    if (cli instanceof Error) vi.mocked(getCliDefaults).mockRejectedValue(cli);
    else vi.mocked(getCliDefaults).mockResolvedValue(cli);
    show({ sessionEffort });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(result.current.effortLabel).toBe(label);
  });

  it('keeps the model Claude chose for a live session when a provider default is set later', async () => {
    vi.mocked(getCliDefaults).mockResolvedValue({ model: null, effort: 'low' });
    useAdaptersStore.setState({
      adapters: [{ id: 'claude', name: 'Claude', models: [small, big] }] as unknown as ComposerAdapter[],
    });
    useProviderSettingsStore.setState({ settings: { claude: { defaultModel: 'big' } } });
    show({ adapterId: 'claude', sessionEffort: 'low' });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(result.current.resolvedModelId).toBe('small');
    expect(result.current.effortForModel(small as CatalogModel)?.value).toBe('low');
  });

  it.each([
    ['claude', [{ ...small, id: 'default', label: 'Default' }, big]],
    ['codex', [small, big]],
  ])('after "Use CLI setting" a live %s chat tunes the model it switched to', async (adapterId, models) => {
    useAdaptersStore.setState({
      adapters: [{ id: adapterId, name: adapterId, models }] as unknown as ComposerAdapter[],
    });
    vi.mocked(getCliDefaults).mockResolvedValue({ model: 'big', effort: 'low' });
    show({ adapterId, model: 'default', sessionEffort: 'low' });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect([result.current.modelLabel, result.current.supportedEfforts]).toEqual(['Big', ['low', 'xhigh']]);
  });

  it('offers no efforts while it cannot tell which model the live session holds', async () => {
    vi.mocked(getCliDefaults).mockRejectedValue(new Error('502'));
    show({ sessionEffort: 'high' });
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();
    expect(result.current.effortForModel(small as CatalogModel)).toBeNull();
  });

  it('re-reads at each turn boundary: keeps the label meanwhile, drops it on a failure, then recovers', async () => {
    vi.mocked(getCliDefaults).mockResolvedValueOnce({ model: 'big', effort: 'xhigh' });
    show({});
    const { result } = renderHook(() => useComposerConfig('chat-1'));
    await settle();

    let fail!: (error: Error) => void;
    vi.mocked(getCliDefaults).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    show({ processState: 'working' });
    expect(result.current.effortLabel).toBe('Extra-high');
    await act(async () => fail(new Error('502')));
    expect(result.current.effortLabel).toBeNull();

    vi.mocked(getCliDefaults).mockResolvedValueOnce({ model: 'big', effort: 'low' });
    show({ processState: 'idle' });
    await settle();
    expect(result.current.effortLabel).toBe('Low');
  });
});
