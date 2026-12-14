/** Picking a model or a provider: the menu stays open and locked until the daemon answers. */
import { describe, expect, it } from 'vitest';
import {
  api,
  CLAUDE,
  CODEX,
  deferred,
  extras,
  makeChat,
  modelRow,
  modelTrigger,
  openModelMenu,
  PORT,
  providerTab,
  renderToolbar,
  seedCatalog,
  thread,
  toastError,
} from './toolbar-rig';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';

const menu = () => screen.queryByTestId('composer-provider-model-popover');
const isLocked = (id: string) => modelRow(id).getAttribute('aria-disabled') === 'true';

/** The next model PATCH, answered by hand. */
function holdPatch() {
  const answer = deferred<Chat>();
  api.setChatConfig.mockReturnValueOnce(answer.promise);
  return (chat: Partial<Chat>) => act(async () => answer.resolve(makeChat(chat)));
}

it('a pick locks the menu until its own request settles, then the new model can be tuned', async () => {
  const user = userEvent.setup();
  const answer = holdPatch();
  const { broadcast } = renderToolbar();
  await openModelMenu();
  act(() => {
    fireEvent.keyDown(modelRow('opus'), { key: 'Enter' });
    fireEvent.click(modelRow('default'));
  });
  expect(modelRow('opus')).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(modelRow('opus')).toHaveFocus();
  // Hovering, pressing and leaving a locked row all keep the focus on the pick.
  await user.hover(modelRow('default'));
  expect(modelRow('opus')).toHaveFocus();
  await user.click(modelRow('default'));
  expect(modelRow('opus')).toHaveFocus();
  await user.hover(modelTrigger());
  expect(modelRow('opus')).toHaveFocus();
  expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { model: 'opus' });
  expect(isLocked('opus')).toBe(true);
  expect(modelRow('sonnet')).toHaveAccessibleName('Sonnet 4.5, selected');
  expect(modelTrigger()).toHaveTextContent('Sonnet 4.5');
  expect(providerTab('claude')).toBeDisabled();
  fireEvent.click(screen.getByTestId('composer-model-sonnet-effort-max'));
  fireEvent.click(screen.getByTestId('composer-model-sonnet-feature-ultracode'));
  expect(api.setChatTuning).not.toHaveBeenCalled();

  // Another client's change is not this pick's answer.
  broadcast({ model: 'default' });
  expect(modelRow('default')).toHaveAccessibleName(/selected/);
  expect(isLocked('opus')).toBe(true);

  await answer({ model: 'opus' });
  expect(modelRow('opus')).toHaveAccessibleName('Opus 5, selected');
  expect(isLocked('opus')).toBe(false);
  fireEvent.click(screen.getByTestId('composer-model-opus-effort-max'));
  expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { effort: 'max' });
});

it('a refused pick says why and unlocks the menu on the old model', async () => {
  api.setChatConfig.mockRejectedValueOnce(new Error('Model is not available'));
  renderToolbar();
  await openModelMenu();
  fireEvent.click(modelRow('opus'));
  expect(isLocked('opus')).toBe(true);

  await waitFor(() => expect(isLocked('opus')).toBe(false));
  expect(modelRow('sonnet')).toHaveAccessibleName('Sonnet 4.5, selected');
  expect(toastError).toHaveBeenCalledExactlyOnceWith('Could not switch model', {
    description: 'Model is not available',
  });
});

describe('a pick left behind', () => {
  const daemon = getActiveDaemon();
  it.each<[string, string, (broadcast: (chat: Partial<Chat>) => void) => Promise<void> | void]>([
    ['another chat', 'chat-b', (broadcast) => broadcast({ id: 'chat-b' })],
    ['another daemon', 'chat-a', () => act(() => setActiveDaemon({ ...daemon, id: 'another-daemon' }))],
    [
      'the menu closed and reopened',
      'chat-a',
      async () => {
        await userEvent.keyboard('{Escape}');
        await openModelMenu();
      },
    ],
  ])('does not settle the next one when it answers late: %s', async (_case, chatId, leave) => {
    const answerOld = holdPatch();
    const { broadcast } = renderToolbar();
    await openModelMenu();
    fireEvent.click(modelRow('opus'));
    expect(isLocked('opus')).toBe(true);
    try {
      await leave(broadcast);
      expect(isLocked('opus')).toBe(false);

      const answerNew = holdPatch();
      fireEvent.click(modelRow('opus'));
      await answerOld({ model: 'opus' });
      expect(isLocked('opus')).toBe(true);
      await answerNew({ id: chatId, model: 'opus' });
      expect(isLocked('opus')).toBe(false);
    } finally {
      act(() => setActiveDaemon(daemon));
    }
  });
});

it.each([true, false])("another provider's model switches the chat in place (daemon agrees: %s)", async (agrees) => {
  const answer = deferred<Chat>();
  api.switchChatProvider.mockReturnValueOnce(answer.promise);
  seedCatalog(CLAUDE, CODEX);
  thread.messages = [{ id: 'm1' }];
  renderToolbar();
  await openModelMenu();

  fireEvent.mouseDown(providerTab('codex'));
  expect(screen.getByText('Codex models')).toBeInTheDocument();
  expect(api.switchChatProvider).not.toHaveBeenCalled();

  fireEvent.click(modelRow('gpt'));
  expect(api.switchChatProvider).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { adapterId: 'codex', model: 'gpt' });
  expect(api.setChatConfig).not.toHaveBeenCalled();
  expect(screen.queryByTestId('composer-tuning-warning')).toBeNull();
  expect(providerTab('codex')).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByTestId('composer-model-gpt-tuning')).toBeNull();

  await act(async () => {
    if (agrees) answer.resolve(makeChat({ adapterId: 'codex', model: 'gpt' }));
    else answer.reject(new Error('Switch refused'));
  });
  const selected = agrees ? 'gpt' : 'sonnet';
  expect(modelRow(selected)).toHaveAccessibleName(/, selected$/);
  expect(screen.getByTestId(`composer-model-${selected}-tuning`)).toBeVisible();
  expect(providerTab('codex')).toBeEnabled();
});

it.each<[string, () => Promise<unknown> | void]>([
  ['Escape', () => userEvent.keyboard('{Escape}')],
  ['an outside click', () => void fireEvent.pointerDown(document.body, { button: 0 })],
  ['the trigger', () => userEvent.click(modelTrigger())],
])('a pick of the current model leaves the menu open until %s, which returns focus', async (_how, dismiss) => {
  renderToolbar();
  await openModelMenu();
  fireEvent.click(modelRow('sonnet'));
  expect(menu()).toBeVisible();
  expect(api.setChatConfig).not.toHaveBeenCalled();

  await dismiss();

  expect(menu()).toBeNull();
  await waitFor(() => expect(modelTrigger()).toHaveFocus());
});

it('the combined menu stays open for a model pick and closes on a permission pick', async () => {
  api.setChatConfig.mockResolvedValueOnce(makeChat({ model: 'opus' }));
  renderToolbar();
  fireEvent.pointerDown(screen.getByTestId('composer-model-permission-select'), { button: 0 });
  fireEvent.click(modelRow('opus'));
  expect(await screen.findByTestId('composer-model-opus-tuning')).toBeVisible();

  fireEvent.click(screen.getByTestId('composer-permission-mode-select-option-acceptEdits'));

  expect(screen.queryByTestId('composer-model-opus-tuning')).toBeNull();
  expect(api.setChatConfig).toHaveBeenLastCalledWith(PORT, 'chat-a', { permissionMode: 'acceptEdits' });
});

describe('a live Codex chat switched from Sol to Astra', () => {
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

  it('names the next turn’s model and keeps Codex’s last report apart until a turn runs on it', async () => {
    seedCatalog(codex);
    api.getEffectiveModel.mockResolvedValue('sol');
    const { broadcast } = renderToolbar(live);
    await waitFor(() => expect(label()).toBe('Provider and model: Astra Extra-high. Codex last reported: Sol'));
    expect(api.getEffectiveModel).toHaveBeenCalledWith(PORT, 'codex', 'proj-1', 'chat-a');
    await openModelMenu();
    expect(report()).toHaveTextContent('Next turn: AstraCodex last reported: Sol');
    expect(modelRow('astra')).toHaveAccessibleName('Astra, selected');
    await userEvent.keyboard('{Escape}');

    thread.isRunning = true;
    extras.state.runState = { type: 'running' };
    broadcast(live);
    await waitFor(() =>
      expect(label()).toBe(
        'Provider and model: Astra Extra-high. Model changes apply after this turn. Codex last reported: Sol',
      ),
    );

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
