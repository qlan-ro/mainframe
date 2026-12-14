/** Which model the next prompt goes out with, apart from what Codex last reported running. */
import { describe, expect, it } from 'vitest';
import {
  api,
  CODEX,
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
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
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
    await waitFor(() => expect(label()).toBe('Provider and model: Astra Extra-high. Codex last reported: Sol'));
    expect(api.getEffectiveModel).toHaveBeenCalledWith(PORT, 'codex', 'proj-1', 'chat-a');
    await expectTooltip(modelTrigger(), 'Next turn: Astra Extra-high. Codex last reported: Sol.');
    await openModelMenu();
    expect(report()).toHaveTextContent('Next turn: AstraCodex last reported: Sol');
    expect(modelRow('astra')).toHaveAccessibleName('Astra, selected');
    await userEvent.keyboard('{Escape}');

    thread.isRunning = true;
    extras.state.runState = { type: 'running' };
    broadcast(live);
    const locked = 'Astra Extra-high. Model changes apply after this turn. Codex last reported: Sol';
    await waitFor(() => expect(label()).toBe(`Provider and model: ${locked}`));
    await expectTooltip(modelTrigger(), `Next turn: ${locked}.`);
    expect(chip()).toHaveAccessibleName(
      expect.stringMatching(/^Model and permissions: Astra Extra-high · Model changes/),
    );
    expect(chip()).not.toHaveAttribute('title');
    await expectTooltip(chip(), /^Next turn: Astra Extra-high · Model changes .* · Codex last reported: Sol · /);

    api.getEffectiveModel.mockResolvedValue('astra');
    thread.isRunning = false;
    extras.state.runState = { type: 'idle' };
    broadcast(live);
    await waitFor(() => expect(label()).toBe('Provider and model: Astra Extra-high'));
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
    await waitFor(() => expect(label()).toBe('Provider and model: Astra Medium'));
    await openModelMenu();
    expect(report()).toBeNull();
  });
});

describe('a live Codex chat on Sol that the CLI configures for Astra', () => {
  it.each([
    ['resolves the CLI setting', { model: 'astra', effort: 'xhigh' }, 'Astra', 'Use CLI setting · Astra'],
    ['cannot read the CLI setting', new Error('502'), 'Use CLI setting', 'Use CLI setting'],
  ] as const)('after "Use CLI setting", when the daemon %s', async (_case, held, next, row) => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    if (held instanceof Error) api.getCliDefaults.mockRejectedValue(held);
    else api.getCliDefaults.mockResolvedValue(held);
    renderToolbar({ ...live, model: 'default' });
    await waitFor(() => expect(label()).toBe(`Provider and model: ${next} Extra-high. Codex last reported: Sol`));
    await openModelMenu();
    expect(report()).toHaveTextContent(`Next turn: ${next}Codex last reported: Sol`);
    expect(modelRow('default')).toHaveAccessibleName(`${row}, selected`);
  });

  it('keeps a held provider default named and lets "Use CLI setting" switch to the CLI', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    api.getCliDefaults.mockResolvedValue({ model: 'sol', effort: 'high' });
    renderToolbar({ ...live, model: undefined, sessionEffort: 'high' });
    await act(async () => useSettingsStore.getState().loadProviders({ codex: { defaultModel: 'astra' } }));
    await waitFor(() => expect(label()).toBe('Provider and model: Sol High'));
    await openModelMenu();
    expect(modelRow('sol')).toHaveAccessibleName('Sol, selected');
    expect(modelRow('default')).toHaveAccessibleName('Use CLI setting');
    fireEvent.click(modelRow('default'));
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { model: 'default' });
  });

  it('leaves the next turn to an unresolved CLI choice when its held model cannot be read', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    api.getCliDefaults.mockRejectedValue(new Error('502'));
    renderToolbar({ ...live, model: undefined, sessionEffort: 'high' });
    await waitFor(() => expect(label()).toBe('Provider and model: Use CLI setting High. Codex last reported: Sol'));
    await openModelMenu();
    expect(modelRow('default')).toHaveAccessibleName('Use CLI setting, selected');
  });
});
