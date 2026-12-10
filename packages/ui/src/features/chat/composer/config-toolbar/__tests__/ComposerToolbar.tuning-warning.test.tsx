/** The mid-session tuning warning (#288): what asks first, what the dialog says, and what reaches the daemon. */
import { describe, expect, it } from 'vitest';
import { api, modelRow, modelTrigger, openModelMenu, PORT, renderToolbar, thread, extras } from './toolbar-rig';
import { act, fireEvent, screen } from '@testing-library/react';
import { useUiPrefs } from '@/store/ui-prefs';

const dialog = () => screen.queryByTestId('composer-tuning-warning');
const menuOpen = () => screen.queryByTestId('composer-provider-model-popover') !== null;
const click = (part: 'confirm' | 'cancel' | 'suppress') =>
  fireEvent.click(screen.getByTestId(`composer-tuning-warning-${part}`));

const MODEL = {
  noun: 'model',
  pick: () => fireEvent.click(modelRow('opus')),
  call: () => api.setChatConfig,
  patch: { model: 'opus' },
  keepsMenu: false,
};
const EFFORT = {
  noun: 'effort',
  pick: () => fireEvent.click(screen.getByTestId('composer-model-sonnet-effort-max')),
  call: () => api.setChatTuning,
  patch: { effort: 'max' },
  keepsMenu: true,
};
const FEATURE = {
  noun: 'Ultracode',
  pick: () => fireEvent.click(screen.getByTestId('composer-model-sonnet-feature-ultracode')),
  call: () => api.setChatTuning,
  patch: { ultracode: true },
  keepsMenu: true,
};

function expectNothingPatched() {
  expect(api.setChatConfig).not.toHaveBeenCalled();
  expect(api.setChatTuning).not.toHaveBeenCalled();
}

describe('once the chat has messages', () => {
  it.each([
    { ...MODEL, tokens: 48_000, size: ' (~48k tokens)' },
    { ...EFFORT, tokens: 640, size: ' (~640 tokens)' },
    { ...FEATURE, tokens: null, size: '' },
  ])('asks before a $noun change: Cancel sends nothing, Confirm sends it once', async (row) => {
    thread.messages = [{ id: 'm1' }];
    extras.state.contextUsage = row.tokens ? { percentage: 24, totalTokens: row.tokens, maxTokens: 200_000 } : null;
    renderToolbar();

    await openModelMenu();
    row.pick();
    expect(menuOpen()).toBe(row.keepsMenu);
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    expect(dialog()).toHaveTextContent(`Change ${row.noun} for this session?`);
    expect(dialog()).toHaveTextContent(
      `Changing model or reasoning effort will invalidate cached context, so your next message re-sends the conversation${row.size} as new input, contributing to your usage or cost.`,
    );
    click('cancel');
    expect(dialog()).toBeNull();
    expectNothingPatched();
    expect(modelTrigger()).toHaveTextContent('Sonnet 4.5');

    if (!row.keepsMenu) await openModelMenu();
    row.pick();
    expect(screen.getByTestId('composer-tuning-warning-confirm')).toHaveTextContent(`Change ${row.noun}`);
    click('confirm');
    expect(dialog()).toBeNull();
    expect(row.call()).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', row.patch);
  });

  it('a re-pick of the effort in effect asks nothing and goes through', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();

    fireEvent.click(screen.getByTestId('composer-model-sonnet-effort-high'));

    expect(dialog()).toBeNull();
    expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { effort: 'high' });
  });

  it('"Don\'t warn again" is kept only with a confirmation, and then nothing asks', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();
    MODEL.pick();
    click('suppress');
    click('cancel');
    expect(useUiPrefs.getState().dontWarnOnTuningChange).toBe(false);
    expectNothingPatched();

    await openModelMenu();
    MODEL.pick();
    click('suppress');
    click('confirm');
    expect(useUiPrefs.getState().dontWarnOnTuningChange).toBe(true);
    expect(JSON.parse(localStorage.getItem('mf:ui-prefs')!).state.dontWarnOnTuningChange).toBe(true);
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', MODEL.patch);

    await openModelMenu();
    EFFORT.pick();
    expect(dialog()).toBeNull();
    expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', EFFORT.patch);
  });

  // The composer is not remounted on a switch, so a parked change could PATCH the chat the user left (R3).
  it('a chat switch drops the question, and the next one is about the new chat', async () => {
    thread.messages = [{ id: 'm1' }];
    const { broadcast } = renderToolbar();
    await openModelMenu();
    MODEL.pick();
    expect(dialog()).not.toBeNull();

    act(() => broadcast({ id: 'chat-b' }));
    expect(dialog()).toBeNull();
    expectNothingPatched();

    await openModelMenu();
    MODEL.pick();
    click('confirm');
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-b', MODEL.patch);
  });
});

it.each([MODEL, EFFORT, FEATURE])('before the first message a $noun change applies at once', async (row) => {
  renderToolbar();
  await openModelMenu();

  row.pick();

  expect(dialog()).toBeNull();
  expect(row.call()).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', row.patch);
});
