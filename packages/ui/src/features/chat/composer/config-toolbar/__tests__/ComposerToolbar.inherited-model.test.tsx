/** What the model control tunes for a chat that leaves its model to the CLI. */
import { describe, expect, it } from 'vitest';
import { api, CODEX, modelTrigger, openModelMenu, renderToolbar, seedCatalog } from './toolbar-rig';
import { act, waitFor, within } from '@testing-library/react';
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';

describe('a Codex chat that leaves its model and effort open', () => {
  const codex = {
    ...CODEX,
    models: [
      { id: 'small', label: 'Small', supportedEfforts: ['low', 'medium'], isDefault: true },
      { id: 'big', label: 'Big', supportedEfforts: ['low', 'xhigh'] },
    ],
  } as AdapterInfo;
  const open = { adapterId: 'codex', model: undefined, effort: undefined };
  const label = () => modelTrigger().getAttribute('aria-label');

  it('shows what the CLI configuration makes it start at', async () => {
    seedCatalog(codex);
    api.getCliDefaults.mockResolvedValue({ model: 'big', effort: 'xhigh' });
    renderToolbar(open);
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Use CLI setting · Big Extra-high'));
  });

  it('keeps what its session runs at when the settings change, until it stops', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('big');
    api.getCliDefaults.mockResolvedValue({ model: 'big', effort: 'xhigh' });
    const { broadcast } = renderToolbar({ ...open, processState: 'idle', sessionEffort: 'xhigh' });
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Big Extra-high'));

    const defaults = { defaultModel: 'small', defaultEffort: 'low' } as const;
    await act(async () => useSettingsStore.getState().loadProviders({ codex: defaults }));
    expect(label()).toBe('Provider and model: Codex · Big Extra-high');
    const menu = within(await openModelMenu());
    const efforts = () => menu.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(efforts()).toEqual(['Low', 'Extra-high']);

    api.getEffectiveModel.mockResolvedValue(null);
    broadcast({ ...open, processState: null });
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Small Low'));
    expect(efforts()).toEqual(['Low', 'Medium']);
  });

  it.each([
    ['the model its session holds', { model: 'big', effort: 'xhigh' }, 'Big Extra-high'],
    ['an unknown model beside its effort when that fails too', new Error('502'), 'Model unknown Extra-high'],
  ] as const)('shows, while its running model cannot be read, %s', async (_case, held, shown) => {
    seedCatalog(codex);
    if (held instanceof Error) api.getCliDefaults.mockRejectedValue(held);
    else api.getCliDefaults.mockResolvedValue(held);
    renderToolbar({ ...open, sessionEffort: 'xhigh' });
    await waitFor(() => expect(label()).toBe(`Provider and model: Codex · ${shown}`));
  });

  it.each([
    ['codex', 'its thread still reports the last turn’s model', 'small', '. Codex last reported: Small'],
    ['claude', 'its CLI reports the model it switched to', 'big', ''],
  ])(
    'after "Use CLI setting" a live %s chat tunes its next-turn model when %s',
    async (adapterId, _case, observed, note) => {
      seedCatalog({ ...codex, id: adapterId });
      api.getEffectiveModel.mockResolvedValue(observed);
      api.getCliDefaults.mockResolvedValue({ model: 'big', effort: 'low' });
      renderToolbar({ ...open, adapterId, model: 'default', processState: 'idle', sessionEffort: 'low' });
      await waitFor(() => expect(label()).toBe(`Provider and model: Codex · Big Low${note}`));
      const menu = within(await openModelMenu());
      expect(menu.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['Low', 'Extra-high']);
    },
  );
});
