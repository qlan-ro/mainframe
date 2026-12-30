/** The choice of the model that uses the apps, and who the pane says gets the pictures. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS, type AdapterInfo, type ComputerModel } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { updateGeneralSettings } from '@/lib/api/settings';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { ComputerUsePane } from '../ComputerUsePane';

vi.mock('@/lib/api/computer', () => ({
  computerApi: { host: async () => ({ supported: true, state: { state: 'helperMissing' } }) },
}));
vi.mock('@/lib/api/settings');
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => true }));

const efforts: ComputerModel['effort'][] = ['low', 'high'];
const adapter = (id: string, name: string, models: object[]) =>
  ({ id, name, installed: true, capabilities: {}, models }) as unknown as AdapterInfo;
const ADAPTERS = [
  adapter('claude', 'Claude', [
    { id: 'sonnet', label: 'Sonnet 5.6', supportedEfforts: efforts, supportsUltracode: true, isDefault: true },
  ]),
  adapter('codex', 'Codex', [{ id: 'luna', label: 'GPT-6 Luna', supportedEfforts: efforts, supportsFast: true }]),
  adapter('antigravity', 'Antigravity', [{ id: 'gemini', label: 'Gemini' }]),
];

const show = async (model?: ComputerModel) => {
  useSettingsStore.setState({
    general: { ...GENERAL_DEFAULTS, computerUse: { enabled: true, ...(model && { model }) } },
  });
  render(<ComputerUsePane port={1} />, { wrapper: TooltipProvider });
  return screen.findByTestId('computer-use-model-trigger');
};
const stored = () => useSettingsStore.getState().general.computerUse;
const pane = () => screen.getByTestId('settings-pane-computer-use');

beforeEach(() => {
  vi.resetAllMocks();
  resetAdapters();
  seedAdapters(ADAPTERS);
});

it('is each session’s own model until the person picks one, and names who gets the pictures then', async () => {
  const trigger = await show();
  expect(trigger).toHaveTextContent('Same as the session');
  expect(pane()).toHaveTextContent('go to the session’s provider');
  fireEvent.click(trigger);
  expect(screen.getByTestId('computer-use-model-same')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('tab', { name: /Antigravity/ })).toBeNull();
  expect(screen.queryByTestId('composer-model-permissions-chip')).toBeNull();

  fireEvent.change(screen.getByTestId('composer-model-search'), { target: { value: 'luna' } });
  fireEvent.click(screen.getByRole('option', { name: /GPT-6 Luna/ }));
  const luna = { adapterId: 'codex', model: 'luna' };
  await waitFor(() => expect(updateGeneralSettings).toHaveBeenLastCalledWith(1, { computerUse: { model: luna } }));
  expect(pane()).toHaveTextContent('go to Codex');
  expect(pane()).toHaveTextContent('Its report goes to the provider of the session that asked.');
  expect(pane()).toHaveTextContent('running sessions follow when their agent next starts');
  expect(pane()).toHaveTextContent('Temporary sessions and side chats always use their own model.');

  fireEvent.click(screen.getByTestId('composer-model-luna-feature-fast'));
  expect(stored().model).toEqual({ ...luna, fast: true });
  expect(screen.queryByTestId('composer-model-luna-feature-ultracode')).toBeNull();

  fireEvent.click(screen.getByTestId('computer-use-model-same'));
  await waitFor(() => expect(updateGeneralSettings).toHaveBeenLastCalledWith(1, { computerUse: { model: null } }));
  expect(stored()).toEqual({ enabled: true });
});

it('keeps the model when the switch goes off', async () => {
  const model: ComputerModel = { adapterId: 'claude', model: 'sonnet', effort: 'low' };
  expect(await show(model)).toHaveTextContent('Sonnet 5.6Low');
  fireEvent.click(screen.getByTestId('computer-use-enabled'));
  await waitFor(() => expect(stored()).toEqual({ enabled: false, model }));
});

it.each<[string, ComputerModel, string]>([
  ['model', { adapterId: 'codex', model: 'gone' }, 'Codex doesn’t offer gone, so each session uses its own model.'],
  ['provider', { adapterId: 'other', model: 'x' }, 'other isn’t available, so each session uses its own model.'],
])('says that the chats use their own model while the chosen %s is not there', async (_what, model, text) => {
  await show(model);
  expect(screen.getByTestId('computer-use-model')).toHaveTextContent(text);
  expect(pane()).toHaveTextContent('go to the session’s provider');
});

it('goes back to the last choice when a new one could not be saved', async () => {
  const model: ComputerModel = { adapterId: 'claude', model: 'sonnet' };
  vi.mocked(updateGeneralSettings).mockRejectedValueOnce(new Error('No connection'));
  fireEvent.click(await show(model));
  fireEvent.click(screen.getByTestId('computer-use-model-same'));
  expect(await screen.findByText(/No connection/)).toBeInTheDocument();
  expect(stored().model).toEqual(model);
});

it('keeps a newer choice when an earlier one could not be saved, and goes back only to one that was', async () => {
  const model: ComputerModel = { adapterId: 'codex', model: 'luna' };
  const saves: { resolve: () => void; reject: (error: Error) => void }[] = [];
  vi.mocked(updateGeneralSettings).mockImplementation(
    () => new Promise<never>((resolve, reject) => saves.push({ resolve: resolve as () => void, reject })),
  );
  fireEvent.click(await show(model));
  const fast = screen.getByTestId('composer-model-luna-feature-fast');
  fireEvent.click(fast);
  fireEvent.click(screen.getByTestId('computer-use-model-same'));
  await waitFor(() => expect(saves).toHaveLength(1));
  saves[0]?.reject(new Error('No connection'));
  await waitFor(() => expect(saves).toHaveLength(2));
  expect(stored()).toEqual({ enabled: true });
  expect(screen.queryByText(/No connection/)).toBeNull();

  saves[1]?.reject(new Error('Still none'));
  expect(await screen.findByText(/Still none/)).toBeInTheDocument();
  expect(stored().model).toEqual(model);
});
