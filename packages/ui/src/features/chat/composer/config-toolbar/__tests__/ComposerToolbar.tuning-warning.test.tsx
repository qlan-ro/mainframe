/** The mid-session tuning warning (#288): what asks first, what the dialog says, and what reaches the daemon. */
import { describe, expect, it, vi } from 'vitest';
import {
  api,
  effortStop,
  modelRow,
  modelTrigger,
  openModelMenu,
  PORT,
  renderToolbar,
  thread,
  extras,
} from './toolbar-rig';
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
};
const EFFORT = {
  noun: 'effort',
  pick: () => fireEvent.click(effortStop('sonnet', 'max')),
  call: () => api.setChatTuning,
  patch: { effort: 'max' },
};
const FEATURE = {
  noun: 'Ultracode',
  pick: () => fireEvent.click(screen.getByTestId('composer-model-sonnet-feature-ultracode')),
  call: () => api.setChatTuning,
  patch: { ultracode: true },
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
    expect(menuOpen()).toBe(true);
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);
    expect(dialog()).toHaveTextContent(`Change ${row.noun} for this session?`);
    expect(dialog()).toHaveTextContent(
      `Changing model or reasoning effort will invalidate cached context, so your next message re-sends the conversation${row.size} as new input, contributing to your usage or cost.`,
    );
    click('cancel');
    expect(dialog()).toBeNull();
    expectNothingPatched();
    expect(modelTrigger()).toHaveTextContent('Sonnet 4.5');

    row.pick();
    expect(screen.getByTestId('composer-tuning-warning-confirm')).toHaveTextContent(`Change ${row.noun}`);
    click('confirm');
    expect(dialog()).toBeNull();
    expect(row.call()).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', row.patch);
  });

  it('a re-pick of the effort in effect asks nothing and sends nothing', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();

    fireEvent.click(effortStop('sonnet', 'high'));

    expect(dialog()).toBeNull();
    expectNothingPatched();
  });

  it('asks once for a model at another level, then sends the model and only then its effort', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();
    fireEvent.pointerMove(modelRow('opus'));
    fireEvent.click(screen.getByTestId('composer-model-opus-bar-max'));

    expect(dialog()).toHaveTextContent('Change model and effort for this session?');
    expectNothingPatched();
    click('confirm');

    expect(dialog()).toBeNull();
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { model: 'opus' });
    await vi.waitFor(() =>
      expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { effort: 'max' }),
    );
    expect(screen.queryByTestId('composer-tuning-warning')).toBeNull();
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

    MODEL.pick();
    click('suppress');
    click('confirm');
    expect(useUiPrefs.getState().dontWarnOnTuningChange).toBe(true);
    expect(JSON.parse(localStorage.getItem('mf:ui-prefs')!).state.dontWarnOnTuningChange).toBe(true);
    expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', MODEL.patch);
    await act(async () => {});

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

    expect(menuOpen()).toBe(true);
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
