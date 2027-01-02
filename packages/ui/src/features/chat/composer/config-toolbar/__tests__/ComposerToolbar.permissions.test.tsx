/** The composer's permissions control and its stand-in in the combined chip, through the real toolbar. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, CLAUDE, extras, openPermissions, renderToolbar, seedCatalog, toastError } from './toolbar-rig';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdapterInfo, Chat, ExecutionMode, ProviderConfig } from '@qlan-ro/mainframe-types';
import { setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useSettingsStore } from '@/store/settings';

const trigger = () => screen.getByTestId('composer-permission-mode-select');
const chip = () => screen.getByTestId('composer-model-permission-select');
const option = (mode: string) => screen.getByTestId(`composer-permission-mode-select-option-${mode}`);
const withAuto = (autoMode: boolean): AdapterInfo => ({ ...CLAUDE, capabilities: { planMode: true, autoMode } });

const SLOTS = {
  context: <button type="button">Context ring</button>,
  actions: <button type="button">Send arrow</button>,
};

it('shows only the context and send slots until the chat has loaded', () => {
  renderToolbar(null, 'main', SLOTS);
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Context ring', 'Send arrow']);
});

it('puts permissions on the left, then the ring right before the model, then the send slot (#625, #626)', () => {
  renderToolbar({}, 'main', SLOTS);
  const order = screen
    .getAllByRole('button')
    .map((button) => button.dataset.testid ?? button.textContent)
    .filter((id) => id !== 'composer-model-permission-select');
  expect(order).toEqual(['composer-permission-mode-select', 'Context ring', 'composer-model-select', 'Send arrow']);
});

describe('what the controls say', () => {
  it.each<[string, Partial<Chat>, ProviderConfig, string, string?]>([
    ['Interactive when nothing is set', {}, {}, 'Interactive'],
    ['Interactive for a saved chat without a mode', {}, { defaultMode: 'yolo' }, 'Interactive'],
    ['the chat over the provider default', { permissionMode: 'acceptEdits' }, { defaultMode: 'yolo' }, 'Auto-Edits'],
    ['a stored Auto the adapter cannot offer', { permissionMode: 'auto' }, {}, 'Auto'],
    ['a mode this client does not know, as it is', { permissionMode: 'later' as ExecutionMode }, {}, 'later'],
    ['the mode after the plan', { permissionMode: 'acceptEdits', planMode: true }, {}, 'Planning · then Auto-Edits'],
    [
      'a reported Interactive',
      { permissionMode: 'auto', effectivePermissionMode: 'default' },
      {},
      'Interactive',
      'Auto',
    ],
    [
      'a reported Auto-Edits',
      { permissionMode: 'auto', effectivePermissionMode: 'acceptEdits' },
      {},
      'Auto-Edits',
      'Auto',
    ],
    [
      'a reported plan',
      { permissionMode: 'auto', effectivePermissionMode: 'plan' },
      {},
      'Planning · then Auto',
      'Auto',
    ],
  ])('%s', (_case, chat, provider, status, requested) => {
    useSettingsStore.getState().loadProviders({ claude: provider });
    renderToolbar(chat);

    const full = requested ? `${status} · Requested: ${requested}` : status;
    expect(trigger()).toHaveAccessibleName(`Permission mode: ${full}`);
    expect(trigger()).toHaveTextContent(status);
    expect(chip()).toHaveAccessibleName(`Model and permissions: Claude · Sonnet 4.5 High · ${full}`);
    expect(screen.queryAllByTestId('permission-mode-mismatch')).toHaveLength(requested ? 2 : 0);
  });

  it('the provider default for a draft without a mode (#235)', () => {
    useSettingsStore.getState().loadProviders({ claude: { defaultMode: 'yolo' } });
    extras.state.chatId = '__LOCALID_no-mode';
    setDraftConfig(extras.state.chatId, { projectId: 'p1', adapterId: 'claude', model: 'sonnet' });
    renderToolbar(null);

    expect(trigger()).toHaveTextContent('Unattended');
    expect(chip()).toHaveTextContent('Unattended');
  });

  it('tints an Unattended control, and keeps the mode whole when the model name has to give way', () => {
    renderToolbar({ permissionMode: 'yolo' });

    expect(trigger()).toHaveClass('shrink-0', 'border', 'text-warning', 'border-warning-border', 'bg-warning-surface');
    expect(within(chip()).getByText('Unattended')).toHaveClass('shrink-0');
    expect(within(chip()).getByText(/Sonnet 4.5/)).toHaveClass('min-w-0', 'overflow-hidden');
  });
});

describe('the slider', () => {
  const names = () => screen.getAllByTestId(/^composer-permission-mode-select-option-/).map((name) => name.textContent);
  const hint = () => screen.getByTestId('composer-permission-section').querySelector('p');

  it.each([
    ['the adapter advertises it (#325)', [withAuto(true)], ['Interactive', 'Auto-Edits', 'Auto', 'Unattended']],
    ['the adapter does not', [withAuto(false)], ['Interactive', 'Auto-Edits', 'Unattended']],
    ['no adapter is resolved yet', [], ['Interactive', 'Auto-Edits', 'Unattended']],
  ])('offers Auto by capability: %s', async (_case, adapters, labels) => {
    seedCatalog(...adapters);
    renderToolbar();
    await openPermissions();

    expect(names()).toEqual(labels);
    expect(screen.getByRole('slider', { name: 'Permissions' })).toHaveAttribute('aria-valuetext', 'Interactive');
    expect(hint()).toHaveTextContent('Approve every action.');
    expect(screen.queryByTestId('composer-permission-planning-note')).toBeNull();
  });

  it.each([
    ['claude', 'Edits and some safe commands run without asking.'],
    ['codex', 'Runs commands in the project folder, else asks.'],
  ])('says what Auto-Edits does for %s before it is chosen', async (adapterId, line) => {
    seedCatalog({ ...CLAUDE, id: adapterId });
    renderToolbar({ adapterId });
    await openPermissions();
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Permissions' }), { key: 'ArrowRight' });

    expect(hint()).toHaveTextContent(line);
    expect(api.setOption).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<Chat>, string, boolean]>([
    ['another in effect', { effectivePermissionMode: 'default' }, 'This session is running as Interactive.', false],
    ['a pending plan', { planMode: true }, 'The agent decides what needs approval, after the plan.', true],
  ])('keeps the requested mode checked and says so with %s', async (_case, chat, line, planning) => {
    seedCatalog(withAuto(true));
    renderToolbar({ permissionMode: 'auto', ...chat });
    await openPermissions();

    expect(option('auto')).toHaveAttribute('data-state', 'checked');
    expect(hint()).toHaveTextContent(line);
    expect(screen.queryByTestId('composer-permission-planning-note') != null).toBe(planning);
    fireEvent.click(option('acceptEdits'));

    expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', 'mode', 'acceptEdits');
  });
});

it.each([
  ['default', 'acceptEdits', 'Auto-Edits'],
  ['acceptEdits', 'default', 'Interactive'],
  ['auto', 'default', 'Interactive'],
  ['yolo', 'default', 'Interactive'],
] as const)('⇧⇥ takes %s to %s without asking, and announces it (C12)', (permissionMode, next, label) => {
  const { cyclePermission } = renderToolbar({ permissionMode });
  const announcement = screen.getByTestId('composer-permission-announcement');
  expect(announcement).toBeEmptyDOMElement();

  cyclePermission();

  expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', 'chat-a', 'mode', next);
  // The mode asked for, though the chat still carries the old one.
  expect(announcement).toHaveTextContent(`Permissions: ${label} · ⇧⇥ to switch`);
});

describe('turning Unattended on', () => {
  afterEach(() => vi.restoreAllMocks());

  /** jsdom lays nothing out: the container query's choice is made here. */
  function showOnly(testId: string) {
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.testid === testId ? document.body : null;
    });
  }

  it.each(['cancel', 'refusal'])('starts the next arrow at Auto-Edits after %s', async (outcome) => {
    seedCatalog(withAuto(true));
    renderToolbar({ id: outcome, permissionMode: 'acceptEdits' });
    showOnly('composer-permission-mode-select');
    await openPermissions();
    const track = screen.getByRole('slider', { name: 'Permissions' });
    const press = (...keys: string[]) => keys.forEach((key) => fireEvent.keyDown(track, { key }));
    if (outcome === 'cancel') {
      press('End', 'Enter');
      fireEvent.click(await screen.findByTestId('composer-unattended-confirm-cancel'));
      await waitFor(() => expect(track).toHaveFocus());
    } else {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      api.setOption.mockRejectedValueOnce(new Error('refused'));
      press('ArrowRight', 'Enter');
      await waitFor(() => expect(toastError).toHaveBeenCalled());
    }
    press('ArrowLeft', 'Enter');
    expect(api.setOption.mock.lastCall?.[3]).toBe('default');
  });

  it.each([
    ['the permissions control in a wide composer', 'composer-permission-mode-select'],
    ['the chip that stands in for it in a narrow one', 'composer-model-permission-select'],
  ])(
    'asks first from %s; Cancel returns focus to the slider, and only the confirmation applies it',
    async (_what, testId) => {
      // The question is asked once per session, so each row has a session of its own.
      renderToolbar({ id: `asked-from-${testId}` });
      showOnly(testId);
      fireEvent.click(screen.getByTestId(testId));
      fireEvent.click(await screen.findByTestId('composer-permission-mode-select-option-yolo'));
      expect(await screen.findByText('Run this session unattended?')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('composer-unattended-confirm-cancel'));
      await waitFor(() => expect(screen.getByTestId('composer-permission-slider-track')).toHaveFocus());

      fireEvent.click(option('yolo'));
      const confirm = await screen.findByTestId('composer-unattended-confirm-confirm');
      expect(api.setOption).not.toHaveBeenCalled();
      fireEvent.click(confirm);

      expect(api.setOption).toHaveBeenCalledExactlyOnceWith('claude', `asked-from-${testId}`, 'mode', 'yolo');
    },
  );
});

it.each(['names', 'keys'])('can take Auto-Edits back with %s before the server replies', async (how) => {
  renderToolbar({ permissionMode: 'default' });
  await openPermissions();
  if (how === 'names') {
    fireEvent.click(option('acceptEdits'));
    fireEvent.click(option('default'));
  } else {
    const track = screen.getByRole('slider', { name: 'Permissions' });
    for (const key of ['ArrowRight', 'Enter', 'Home', 'Enter']) fireEvent.keyDown(track, { key });
  }
  expect(api.setOption.mock.calls.map((call) => call[3])).toEqual(['acceptEdits', 'default']);
});
