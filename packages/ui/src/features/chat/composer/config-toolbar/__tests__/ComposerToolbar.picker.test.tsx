/** The picker's own paths: search across providers, favourites, the keyboard, the default effort and Settings. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  CLAUDE,
  CODEX,
  extras,
  modelRow,
  openModelMenu,
  PORT,
  providerTab,
  renderToolbar,
  seedCatalog,
  thread,
} from './toolbar-rig';
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
import { setDraftConfig } from '@/features/sessions/runtime/draft-config';
import { useSettingsStore } from '@/store/settings';
import userEvent from '@testing-library/user-event';
import { useModelFavourites } from '@/store/model-favourites';
import { onSurfaceIntent, type SurfaceIntent } from '@/store/surface-intents';

const search = () => screen.getByTestId('composer-model-search');
const rows = () => screen.queryAllByRole('option').map((row) => row.getAttribute('aria-label'));

beforeEach(() => {
  useModelFavourites.setState({ keys: [] });
  seedCatalog(CLAUDE, CODEX);
});

it('a search reaches every provider, and Enter picks its first hit before the first message', async () => {
  const user = userEvent.setup();
  renderToolbar();
  await openModelMenu();

  await user.type(search(), 'gp');
  expect(rows()).toEqual(['GPT']);
  await user.keyboard('{Enter}');

  expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { adapterId: 'codex', model: 'gpt' });
  await user.clear(search());
  await user.type(search(), 'nothing like it');
  expect(screen.getByTestId('composer-model-none')).toBeInTheDocument();
});

it('another provider’s model at a level switches a live chat in place, effort included', async () => {
  api.switchChatProvider.mockResolvedValue(undefined as never);
  thread.messages = [{ id: 'm1' }];
  renderToolbar();
  await openModelMenu();
  fireEvent.click(providerTab('codex'));
  fireEvent.pointerMove(modelRow('gpt'));
  fireEvent.click(screen.getByTestId('composer-model-gpt-bar-low'));

  expect(api.switchChatProvider).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', {
    adapterId: 'codex',
    model: 'gpt',
    tuning: { effort: 'low' },
  });
  expect(api.setChatConfig).not.toHaveBeenCalled();
  expect(screen.queryByTestId('composer-tuning-warning')).toBeNull();
});

it('stars a model by its row or ⌘D, and the favourites tile lists it across providers', async () => {
  renderToolbar();
  await openModelMenu();
  fireEvent.pointerMove(modelRow('opus'));
  fireEvent.click(screen.getByTestId('composer-model-favourite-opus'));
  fireEvent.click(providerTab('codex'));
  act(() => modelRow('gpt').focus());
  fireEvent.keyDown(modelRow('gpt'), { key: 'd', metaKey: true });
  expect(screen.getByTestId('composer-model-announcement')).toHaveTextContent('GPT added to Favourites');

  fireEvent.click(screen.getByTestId('composer-model-favourites'));
  expect(rows()).toEqual(['Opus 5', 'GPT']);
  expect(JSON.parse(localStorage.getItem('mf:model-favourites')!).state.keys).toEqual(['claude\nopus', 'codex\ngpt']);

  act(() => modelRow('opus').focus());
  fireEvent.keyDown(modelRow('opus'), { key: 'd', ctrlKey: true });
  expect(rows()).toEqual(['GPT']);
});

it('the keyboard walks search, list and levels: ↓ into the list, → sweeps, Enter picks the model at that level', async () => {
  const user = userEvent.setup();
  renderToolbar();
  await openModelMenu();
  expect(modelRow('sonnet')).toHaveFocus();

  await user.keyboard('{ArrowDown}');
  expect(modelRow('opus')).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByTestId('composer-model-opus-levels')).toHaveTextContent('Max');
  await user.keyboard('{Escape}');
  expect(screen.getByTestId('composer-model-opus-levels')).toHaveTextContent('High');
  expect(screen.getByTestId('composer-provider-model-popover')).toBeInTheDocument();
  await user.keyboard('{ArrowRight}{Enter}');

  expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { model: 'opus' });
  await vi.waitFor(() => expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { effort: 'max' }));

  await act(async () => {});
  // Use CLI setting, Sonnet, then past the top into the search.
  await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
  expect(search()).toHaveFocus();
  await user.keyboard('s');
  expect(search()).toHaveValue('s');
});

it('“Use default” gives the chat’s effort up so it inherits again', async () => {
  renderToolbar({ effort: 'max' });
  await openModelMenu();
  fireEvent.click(screen.getByTestId('composer-model-sonnet-effort-reset'));
  expect(api.setChatTuning).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { effort: null });
});

it('+ opens Settings at Providers and closes the picker', async () => {
  const intents: SurfaceIntent[] = [];
  const stop = onSurfaceIntent((intent) => intents.push(intent));
  renderToolbar();
  await openModelMenu();
  fireEvent.click(screen.getByTestId('composer-model-add-provider'));
  stop();

  expect(intents).toEqual([{ type: 'open-settings', tab: 'providers' }]);
  expect(screen.queryByTestId('composer-provider-model-popover')).toBeNull();
});

describe('another provider’s rows', () => {
  const draft = () => {
    extras.state.chatId = '__LOCALID_rows';
    setDraftConfig('__LOCALID_rows', { projectId: 'p1', adapterId: 'claude', model: 'sonnet', effort: 'high' });
  };
  it.each<[string, () => void, Record<string, ProviderConfig>, string]>([
    ['a live chat keeps Codex’s own effort', () => (thread.messages = [{ id: 'm1' }]), {}, 'Default'],
    [
      'even with one in Settings',
      () => (thread.messages = [{ id: 'm1' }]),
      { codex: { defaultEffort: 'low' } },
      'Default',
    ],
    ['a draft starts on Settings’ effort', draft, { codex: { defaultEffort: 'low' } }, 'Low'],
    ['a draft leaves it to Codex’s own config', draft, {}, 'Default'],
  ])('show the effort a pick by name gives, not this chat’s: %s', async (_case, setup, providers, shown) => {
    setup();
    useSettingsStore.getState().loadProviders(providers);
    renderToolbar(thread.messages.length ? {} : null);
    await openModelMenu();
    fireEvent.change(search(), { target: { value: 'gp' } });
    fireEvent.pointerMove(modelRow('gpt'));
    expect(screen.getByTestId('composer-model-gpt-levels')).toHaveTextContent(shown);
  });

  it('take a level only from the keyboard or a bar', async () => {
    api.switchChatProvider.mockResolvedValue(undefined as never);
    thread.messages = [{ id: 'm1' }];
    const user = userEvent.setup();
    renderToolbar();
    await openModelMenu();
    fireEvent.click(providerTab('codex'));
    act(() => modelRow('gpt').focus());
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('composer-model-gpt-levels')).toHaveTextContent('Low');
    await user.keyboard('{Enter}');
    expect(api.switchChatProvider).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', {
      adapterId: 'codex',
      model: 'gpt',
      tuning: { effort: 'low' },
    });
  });
});

it.each<[string, () => Element]>([
  ['name', () => modelRow('opus')],
  ['level', () => screen.getByTestId('composer-model-opus-levels').firstElementChild!],
])('a click on the %s picks the model alone, even with its bars swept', async (_part, target) => {
  const user = userEvent.setup();
  renderToolbar();
  await openModelMenu();
  await user.hover(modelRow('opus'));
  await user.hover(screen.getByTestId('composer-model-opus-bar-max'));
  expect(screen.getByTestId('composer-model-opus-levels')).toHaveTextContent('Max');
  // No pointer move: user-event's leaves carry no related target, which ends any sweep first.
  fireEvent.click(target());

  expect(api.setChatConfig).toHaveBeenCalledExactlyOnceWith(PORT, 'chat-a', { model: 'opus' });
  await act(() => new Promise((done) => setTimeout(done)));
  expect(api.setChatTuning).not.toHaveBeenCalled();
});

it('⌘D on the selected favourite hands its stop to the next one, and ↓ from the search reaches a listed row', async () => {
  useModelFavourites.setState({ keys: ['claude\nsonnet', 'codex\ngpt'] });
  const user = userEvent.setup();
  renderToolbar();
  await openModelMenu();
  fireEvent.click(screen.getByTestId('composer-model-favourites'));
  act(() => modelRow('sonnet').focus());
  await user.keyboard('{Meta>}d{/Meta}');

  expect(rows()).toEqual(['GPT']);
  expect(modelRow('gpt')).toHaveFocus();
  expect(modelRow('gpt')).toHaveAttribute('tabindex', '0');
  await user.keyboard('{ArrowUp}');
  expect(search()).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(modelRow('gpt')).toHaveFocus();
});

it('the footer’s permissions open on the slider, and Escape hands the focus back to the chip', async () => {
  const user = userEvent.setup();
  renderToolbar();
  await openModelMenu();
  const chip = screen.getByTestId('composer-model-permissions-chip');
  await user.click(chip);
  expect(within(screen.getByTestId('composer-model-permissions')).getByRole('slider')).toHaveFocus();

  await user.keyboard('{Escape}');
  expect(screen.queryByTestId('composer-model-permissions')).toBeNull();
  expect(chip).toHaveFocus();
});
