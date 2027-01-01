/** Which model the next prompt goes out with, apart from what Codex last reported running. */
import { describe, expect, it } from 'vitest';
import {
  api,
  CODEX,
  deferred,
  extras,
  modelRow,
  modelTrigger,
  openModelMenu,
  PORT,
  renderToolbar,
  seedCatalog,
  thread,
} from './toolbar-rig';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, Chat, CliDefaults } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';

const codex = {
  ...CODEX,
  models: [
    { id: 'sol', label: 'Sol', supportedEfforts: ['low', 'high'] },
    { id: 'astra', label: 'Astra', supportedEfforts: ['medium', 'xhigh'] },
  ],
} as AdapterInfo;
const live: Partial<Chat> = {
  adapterId: 'codex',
  model: 'astra',
  effort: undefined,
  processState: 'idle',
  sessionEffort: 'xhigh',
};
const label = () => modelTrigger().getAttribute('aria-label');
const report = () => screen.queryByTestId('composer-model-current');
const chip = () => screen.getByTestId('composer-model-permission-select');

/** The tooltip `trigger` opens; a closing one can linger while it animates out. */
async function expectTooltip(trigger: HTMLElement, text: string | RegExp) {
  const user = userEvent.setup();
  await user.hover(trigger);
  await waitFor(() =>
    expect(screen.getAllByRole('tooltip').map((tip) => tip.textContent)).toContainEqual(
      typeof text === 'string' ? text : expect.stringMatching(text),
    ),
  );
  await user.unhover(trigger);
}

describe('a live Codex chat switched from Sol to Astra', () => {
  it('names the next turn’s model and keeps Codex’s last report apart until a turn runs on it', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    const { broadcast } = renderToolbar(live);
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Astra Extra-high. Codex last reported: Sol'));
    expect(api.getEffectiveModel).toHaveBeenCalledWith(PORT, 'codex', 'proj-1', 'chat-a');
    await expectTooltip(modelTrigger(), 'Next turn: Codex · Astra Extra-high. Codex last reported: Sol.');
    await openModelMenu();
    expect(report()).toHaveTextContent('Next turn: AstraCodex last reported: Sol');
    expect(modelRow('astra')).toHaveAccessibleName('Astra, selected');
    await userEvent.keyboard('{Escape}');

    thread.isRunning = true;
    extras.state.runState = { type: 'running' };
    broadcast(live);
    const locked = 'Codex · Astra Extra-high. Model changes apply after this turn. Codex last reported: Sol';
    await waitFor(() => expect(label()).toBe(`Provider and model: ${locked}`));
    await expectTooltip(modelTrigger(), `Next turn: ${locked}.`);
    expect(chip()).toHaveAccessibleName(
      expect.stringMatching(/^Model and permissions: Codex · Astra Extra-high · Model changes/),
    );
    expect(chip()).not.toHaveAttribute('title');
    await expectTooltip(
      chip(),
      /^Next turn: Codex · Astra Extra-high · Model changes .* · Codex last reported: Sol · /,
    );

    api.getEffectiveModel.mockResolvedValue('astra');
    thread.isRunning = false;
    extras.state.runState = { type: 'idle' };
    broadcast(live);
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Astra Extra-high'));
    await openModelMenu();
    expect(report()).toBeNull();
  });

  it('says when a live session’s model cannot be read, and drops a stale report once it stops', async () => {
    seedCatalog(codex);
    const { broadcast } = renderToolbar(live);
    await openModelMenu();
    await waitFor(() => expect(report()).toHaveTextContent('Next turn: AstraCodex last reported: unavailable'));
    await userEvent.keyboard('{Escape}');

    api.getEffectiveModel.mockResolvedValue('sol');
    broadcast({ ...live, processState: null, sessionEffort: undefined });
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Astra Medium'));
    await openModelMenu();
    expect(report()).toBeNull();
  });
});

describe('a live Codex chat on Sol that the CLI configures for Astra', () => {
  it.each([
    ['resolves the CLI setting', { model: 'astra', effort: 'xhigh' }, 'Astra', 'Use Codex’s setting · Astra'],
    ['cannot read the CLI setting', new Error('502'), 'Use Codex’s setting', 'Use Codex’s setting'],
  ] as const)('after "Use Codex’s setting", when the daemon %s', async (_case, held, next, row) => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    if (held instanceof Error) api.getCliDefaults.mockRejectedValue(held);
    else api.getCliDefaults.mockResolvedValue(held);
    renderToolbar({ ...live, model: 'default' });
    await waitFor(() =>
      expect(label()).toBe(`Provider and model: Codex · ${next} Extra-high. Codex last reported: Sol`),
    );
    await openModelMenu();
    expect(report()).toHaveTextContent(`Next turn: ${next}Codex last reported: Sol`);
    expect(modelRow('default')).toHaveAccessibleName(`${row}, selected`);
  });

  it('keeps a held provider default named and lets "Use Codex’s setting" switch to the CLI', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    api.getCliDefaults.mockResolvedValue({ model: 'sol', effort: 'high' });
    renderToolbar({ ...live, model: undefined, sessionEffort: 'high' });
    await act(async () => useSettingsStore.getState().loadProviders({ codex: { defaultModel: 'astra' } }));
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Sol High'));
    await openModelMenu();
    expect(modelRow('sol')).toHaveAccessibleName('Sol, selected');
    expect(modelRow('default')).toHaveAccessibleName('Use Codex’s setting');
    fireEvent.click(modelRow('default'));
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('codex', 'chat-a', 'model', 'default');
  });

  it.each([
    ['is still pending', () => new Promise<never>(() => {})],
    ['failed', () => Promise.reject(new Error('502'))],
  ])(
    'checks no row while the read of a held provider default %s, and still lets "Use Codex’s setting" switch',
    async (_case, read) => {
      seedCatalog(codex);
      api.getEffectiveModel.mockResolvedValue('sol');
      api.getCliDefaults.mockImplementation(read);
      renderToolbar({ ...live, model: undefined, sessionEffort: 'high' });
      await waitFor(() =>
        expect(label()).toBe('Provider and model: Codex · Model unknown High. Codex last reported: Sol'),
      );
      await openModelMenu();
      expect(report()).toHaveTextContent('Next turn: Model unknownCodex last reported: Sol');
      expect(screen.queryAllByRole('menuitem', { name: /, selected$/ })).toEqual([]);
      fireEvent.click(modelRow('default'));
      expect(api.setOption).toHaveBeenCalledExactlyOnceWith('codex', 'chat-a', 'model', 'default');
    },
  );
});

describe('a live Codex chat on Sol that inherits its effort and switches to the CLI’s Astra', () => {
  const sol: Partial<Chat> = { ...live, model: 'sol', sessionEffort: 'high' };
  const toCli: Partial<Chat> = { ...sol, model: 'default' };

  it('advertises no held model until the read for the new choice answers, whatever order replies come in', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    api.getCliDefaults.mockResolvedValue({ model: 'sol', effort: 'high' });
    const { broadcast } = renderToolbar(sol);
    await waitFor(() => expect(api.getCliDefaults).toHaveBeenCalled());
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Sol High'));

    const astra = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(astra.promise);
    broadcast(toCli);
    const waiting = 'Provider and model: Codex · Use Codex’s setting High. Codex last reported: Sol';
    await waitFor(() => expect(label()).toBe(waiting));
    const stale = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(stale.promise);
    broadcast(sol);
    const fresh = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(fresh.promise);
    broadcast(toCli);
    await act(async () => astra.resolve({ model: 'sol', effort: 'high' }));
    await act(async () => stale.resolve({ model: 'sol', effort: 'high' }));
    expect(label()).toBe(waiting);
    await act(async () => fresh.resolve({ model: 'astra', effort: 'high' }));
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Astra High. Codex last reported: Sol'));

    broadcast({ ...sol, effort: 'low' });
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Sol High'));
    const again = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(again.promise);
    broadcast(toCli);
    await waitFor(() => expect(label()).toBe(waiting));
    await act(async () => again.resolve({ model: 'sol', effort: 'high' }));
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Sol High'));
  });

  it('names no CLI model after a quick return from Sol until the new read answers, keeping the inherited effort', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    api.getCliDefaults.mockResolvedValue({ model: 'astra', effort: 'high' });
    const { broadcast } = renderToolbar(toCli);
    const astra = 'Provider and model: Codex · Astra High. Codex last reported: Sol';
    await waitFor(() => expect(label()).toBe(astra));

    const held = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(held.promise);
    broadcast(sol);
    await waitFor(() => expect(label()).toBe('Provider and model: Codex · Sol High'));
    const back = deferred<CliDefaults>();
    api.getCliDefaults.mockReturnValueOnce(back.promise);
    broadcast(toCli);
    const waiting = 'Provider and model: Codex · Use Codex’s setting High. Codex last reported: Sol';
    await waitFor(() => expect(label()).toBe(waiting));
    await act(async () => held.resolve({ model: 'astra', effort: 'high' }));
    expect(label()).toBe(waiting);
    await act(async () => back.resolve({ model: 'astra', effort: 'high' }));
    await waitFor(() => expect(label()).toBe(astra));
  });
});

it('does not say a report is missing for a provider whose model is never read', async () => {
  seedCatalog({ ...codex, id: 'grok', name: 'Grok' });
  renderToolbar({ ...live, adapterId: 'grok' });
  await openModelMenu();
  expect(modelRow('astra')).toHaveAccessibleName('Astra, selected');
  expect(report()).toBeNull();
});
