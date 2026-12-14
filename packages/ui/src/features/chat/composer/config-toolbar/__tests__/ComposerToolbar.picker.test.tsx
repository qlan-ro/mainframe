/** The picker's own paths: search across providers, favourites, the keyboard, the default effort and Settings. */
import { beforeEach, expect, it, vi } from 'vitest';
import {
  api,
  CLAUDE,
  CODEX,
  modelRow,
  openModelMenu,
  PORT,
  providerTab,
  renderToolbar,
  seedCatalog,
  thread,
} from './toolbar-rig';
import { act, fireEvent, screen } from '@testing-library/react';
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
