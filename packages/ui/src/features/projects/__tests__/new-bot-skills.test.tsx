import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotSkill } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { resetBotDirectories } from '../bot-directory';
import { NewBotDialog } from '../NewBotDialog';

vi.mock('@/lib/api/project-bots', () => ({
  projectBots: { list: vi.fn(), create: vi.fn(), skills: vi.fn() },
}));
vi.mock('@/lib/host', () => ({ getHost: () => ({ daemons: { list: async () => [], getToken: async () => null } }) }));
vi.mock('@/store/adapters', () => ({
  useAdapters: () => [{ id: 'claude', name: 'Claude Code', installed: true }],
}));
vi.mock('@/store/settings', () => ({
  useSettingsStore: (selector: (s: { general: { defaultAdapterId: string } }) => unknown) =>
    selector({ general: { defaultAdapterId: 'claude' } }),
}));

const skill = (name: string): BotSkill => ({ name, description: `The ${name} skill` });

beforeEach(() => {
  setActiveDaemon({ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null });
  vi.mocked(projectBots.list).mockRejectedValue(new Error('offline'));
});

afterEach(() => {
  cleanup();
  resetBotDirectories();
  vi.clearAllMocks();
});

it('picks real provider skills, marks one the provider dropped, and retries with the form intact', async () => {
  const user = userEvent.setup();
  const skills = vi.mocked(projectBots.skills);
  skills.mockResolvedValueOnce([skill('design-review'), skill('a11y-check')]);
  skills.mockResolvedValue([skill('design-review')]);
  const create = vi.mocked(projectBots.create);
  create.mockRejectedValueOnce(new Error('Not available for this provider in this project: a11y-check.'));
  create.mockResolvedValue({ id: 'finch', name: 'Finch' } as never);
  const close = vi.fn();
  render(
    <DaemonPortProvider port={41000}>
      <NewBotDialog id="p" close={close} />
    </DaemonPortProvider>,
  );
  expect(skills).not.toHaveBeenCalled();
  await user.type(screen.getByTestId('bot-name'), 'Finch');
  await user.type(screen.getByTestId('bot-instructions'), 'Review designs.');
  await user.keyboard('{Escape}');
  expect(close).not.toHaveBeenCalled();
  expect(useConfirmBridge.getState().pending?.body).toBe('This bot is not created yet.');
  act(() => useConfirmBridge.getState().resolve(false));
  await user.click(screen.getByRole('button', { name: 'Claude Code · This Mac · This project · No skills' }));
  for (const name of ['design-review', 'a11y-check']) {
    await user.click(screen.getByTestId('bot-skills-add'));
    await user.click(await screen.findByTestId(`bot-skills-option-${name}`));
  }
  expect(skills).toHaveBeenCalledWith(41000, 'p', 'claude');
  await user.click(screen.getByRole('button', { name: 'Claude Code · This Mac · This project · 2 skills' }));
  expect(screen.queryByTestId('bot-skills')).toBeNull();

  await user.click(screen.getByTestId('bot-create'));
  expect(await screen.findByRole('alert')).toHaveTextContent('a11y-check');
  const dropped = await screen.findByTestId('bot-skill-a11y-check');
  await waitFor(() => expect(dropped).toHaveAttribute('data-missing', 'true'));
  expect(screen.getByTestId('bot-skill-design-review')).not.toHaveAttribute('data-missing');
  expect(screen.getByTestId('bot-create')).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('bot-name')).toHaveValue('Finch');
  expect(screen.getByTestId('bot-instructions')).toHaveValue('Review designs.');

  await user.click(within(dropped).getByTestId('bot-skill-remove-a11y-check'));
  await user.click(screen.getByTestId('bot-create'));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(create).toHaveBeenLastCalledWith(41000, 'p', {
    name: 'Finch',
    instructions: 'Review designs.',
    adapterId: 'claude',
    skills: ['design-review'],
  });
});

it('shows a failed skill list with a retry, and creates without skills when none are picked', async () => {
  const user = userEvent.setup();
  const skills = vi.mocked(projectBots.skills);
  skills.mockRejectedValueOnce(new Error('Couldn’t read this provider’s skills. Try again.'));
  skills.mockResolvedValue([skill('design-review')]);
  vi.mocked(projectBots.create).mockResolvedValue({ id: 'finch', name: 'Finch' } as never);
  render(
    <DaemonPortProvider port={41000}>
      <NewBotDialog id="p" close={vi.fn()} />
    </DaemonPortProvider>,
  );
  await user.click(screen.getByTestId('bot-setup'));
  await user.click(screen.getByTestId('bot-skills-add'));
  await user.keyboard('{Escape}');
  await user.click(await screen.findByTestId('bot-skills-retry'));
  await user.click(screen.getByTestId('bot-skills-add'));
  expect(await screen.findByTestId('bot-skills-option-design-review')).toBeVisible();
  await user.keyboard('{Escape}');
  await user.type(screen.getByTestId('bot-name'), 'Finch');
  await user.click(screen.getByTestId('bot-create'));
  await waitFor(() =>
    expect(projectBots.create).toHaveBeenCalledWith(41000, 'p', expect.objectContaining({ skills: [] })),
  );
});

it('keeps the keyboard in the search field, so Enter adds the highlighted skill when names are cut off', async () => {
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  const user = userEvent.setup();
  vi.mocked(projectBots.skills).mockResolvedValue([skill('design-review'), skill('a11y-check')]);
  render(
    <DaemonPortProvider port={41000}>
      <NewBotDialog id="p" close={vi.fn()} />
    </DaemonPortProvider>,
  );
  await user.click(screen.getByTestId('bot-setup'));
  await user.click(screen.getByTestId('bot-skills-add'));
  await screen.findByTestId('bot-skills-option-a11y-check');
  await user.tab();
  expect(screen.getByPlaceholderText('Search skills…')).toHaveFocus();
  vi.restoreAllMocks();
});
