/** The mid-session tuning warning (#288): what asks first, what the dialog says, and what reaches the daemon. */
import { describe, expect, it, vi } from 'vitest';
import { api, effortStop, modelRow, modelTrigger, openModelMenu, renderToolbar, thread, extras } from './toolbar-rig';
import { act, fireEvent, screen } from '@testing-library/react';
import { useUiPrefs } from '@/store/ui-prefs';

const dialog = () => screen.queryByTestId('composer-tuning-warning');
const menuOpen = () => screen.queryByTestId('composer-provider-model-popover') !== null;
const click = (part: 'confirm' | 'cancel' | 'suppress') =>
  fireEvent.click(screen.getByTestId(`composer-tuning-warning-${part}`));

const MODEL = {
  noun: 'model',
  pick: () => fireEvent.click(modelRow('opus')),
  set: ['model', 'opus'] as const,
};
const EFFORT = {
  noun: 'effort',
  pick: () => fireEvent.click(effortStop('sonnet', 'max')),
  set: ['effort', 'max'] as const,
};
const FEATURE = {
  noun: 'Ultracode',
  pick: () => fireEvent.click(screen.getByTestId('composer-model-sonnet-feature-ultracode')),
  set: ['ultracode', true] as const,
};

function expectNothingPatched() {
  expect(api.setOption).not.toHaveBeenCalled();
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
    if (row.noun === FEATURE.noun) {
      expect(dialog()).toContainElement(document.activeElement as HTMLElement);
      expect(dialog()).toHaveTextContent(`Change ${row.noun} for this session?`);
      expect(dialog()).toHaveTextContent(
        `Changing model or reasoning effort will invalidate cached context, so your next message re-sends the conversation${row.size} as new input, contributing to your usage or cost.`,
      );
    } else
      expect(dialog()).toHaveTextContent(
        `Next message re-sends ${row.size.replace(/[()]/g, '').trim() || 'the conversation'}`,
      );
    click('cancel');
    expect(dialog()).toBeNull();
    expectNothingPatched();
    expect(modelTrigger()).toHaveTextContent('Sonnet 4.5');

    row.pick();
    expect(screen.getByTestId('composer-tuning-warning-confirm')).toHaveTextContent(
      row.noun === FEATURE.noun ? 'Change Ultracode' : 'Change',
    );
    click('confirm');
    expect(dialog()).toBeNull();
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', ...row.set);
  });

  it('discards a staged model when the menu closes', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();
    MODEL.pick();
    expect(modelRow('sonnet')).toHaveTextContent('in use');
    expect(modelRow('opus')).not.toHaveTextContent('in use');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(menuOpen()).toBe(false);
    await openModelMenu();
    expect(dialog()).toBeNull();
    expect(modelTrigger()).toHaveTextContent('Sonnet 4.5');
    expectNothingPatched();
  });

  it('a re-pick of the effort in effect asks nothing and sends nothing', async () => {
    thread.messages = [{ id: 'm1' }];
    renderToolbar();
    await openModelMenu();

    fireEvent.click(effortStop('sonnet', 'high'));

    expect(dialog()).toBeNull();
    expectNothingPatched();
  });

  it.each(['slider', 'row'])(
    'asks once for the model and effort selected with the %s, then saves them in order',
    async (choice) => {
      thread.messages = [{ id: 'm1' }];
      renderToolbar();
      await openModelMenu();
      if (choice === 'slider') {
        MODEL.pick();
        fireEvent.click(effortStop('opus', 'max'));
      } else {
        fireEvent.pointerMove(modelRow('opus'));
        fireEvent.click(screen.getByTestId('composer-model-opus-bar-max'));
      }

      expect(dialog()).toHaveTextContent('Next message re-sends');
      expectNothingPatched();
      click('confirm');

      expect(dialog()).toBeNull();
      await vi.waitFor(() => expect(api.setOption).toHaveBeenCalledTimes(2));
      expect(api.setOption.mock.calls).toEqual([
        ['claude', 'chat-a', 'model', 'opus'],
        ['claude', 'chat-a', 'effort', 'max'],
      ]);
      expect(screen.queryByTestId('composer-tuning-warning')).toBeNull();
    },
  );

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
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', ...MODEL.set);
    await act(async () => {});

    EFFORT.pick();
    expect(dialog()).toBeNull();
    expect(api.setOption).toHaveBeenLastCalledWith('claude', 'chat-a', ...EFFORT.set);
    expect(api.setOption).toHaveBeenCalledTimes(2);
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
    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-b', ...MODEL.set);
  });
});

it.each([MODEL, EFFORT, FEATURE])('before the first message a $noun change applies at once', async (row) => {
  renderToolbar();
  await openModelMenu();

  row.pick();

  expect(dialog()).toBeNull();
  expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', ...row.set);
});
