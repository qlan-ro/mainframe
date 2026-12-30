import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useProjectSettings } from '../project-settings-store';
import { app, directory, fake } from './home-harness';
import { ProjectSettingsPage } from '../settings/WithProjectSettings';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';

beforeEach(() => void render(<ConfirmDialogHost />));

beforeAll(async () => void (await ProjectSettingsPage.load()));

const show = () => render(<TooltipProvider>{app()}</TooltipProvider>);
const openSettings = async () => {
  await screen.findByTestId('bot-workspace');
  act(() => useProjectSettings.getState().open('p'));
};
const leave = () => fireEvent.click(screen.getByRole('button', { name: 'Back to Northwind' }));
const instructions = () => screen.getByRole('textbox', { name: 'Project instructions' });
const showTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

beforeEach(() => {
  localStorage.clear();
  fake.access.mockReturnValue(null);
});
afterEach(() => act(() => useProjectSettings.getState().close()));

it('covers Home without closing its conversation, and gives the focus back on the way out', async () => {
  show();
  const ask = await screen.findByText(/^Ask/);
  ask.focus();
  await openSettings();
  expect(screen.getByRole('button', { name: 'Back to Northwind' })).toHaveFocus();
  expect(ask).toBeInTheDocument();
  expect(ask).not.toBeVisible();
  leave();
  expect(screen.queryByRole('region', { name: 'Project settings' })).toBeNull();
  expect(ask).toBeVisible();
  expect(ask).toHaveFocus();
});

it('keeps an edit of the instructions when saving fails and when the person cancels discarding it', async () => {
  fake.save.mockRejectedValueOnce(new Error('Studio is offline'));
  show();
  await openSettings();
  expect(screen.queryByTestId('save-instructions')).toBeNull();
  fireEvent.click(screen.getByTestId('project-instructions-open'));
  fireEvent.change(instructions(), { target: { value: 'Use British spelling' } });
  fireEvent.click(screen.getByText('Save instructions'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio is offline');
  fireEvent.click(screen.getByTestId('project-instructions-cancel'));
  expect(useConfirmBridge.getState().pending?.body).toMatch(/not saved/);
  act(() => useConfirmBridge.getState().resolve(false));
  expect(instructions()).toHaveValue('Use British spelling');

  const saved = { ...directory, revision: 4, projectInstructions: 'Use British spelling' };
  fake.save.mockResolvedValueOnce(saved);
  fireEvent.click(screen.getByText('Save instructions'));
  expect(await screen.findByText('Saved')).toBeVisible();
  expect(fake.save).toHaveBeenLastCalledWith(42231, 'p', {
    revision: 3,
    projectInstructions: 'Use British spelling',
    myInstructions: 'Private',
  });
});

it.each([
  ['Keep editing mine', 'Mine', 'Mine'],
  ['Discard mine', 'Theirs', undefined],
])('shows instructions saved meanwhile beside the edit, and lets the person choose: %s', async (choice, text, sent) => {
  fake.save.mockRejectedValueOnce(new Error('Revision changed'));
  show();
  await openSettings();
  fireEvent.click(screen.getByTestId('project-instructions-open'));
  fireEvent.change(instructions(), { target: { value: 'Mine' } });
  fake.list.mockResolvedValue({ ...directory, revision: 4, projectInstructions: 'Theirs' });
  fireEvent.click(screen.getByText('Save instructions'));
  const conflict = await screen.findByText(/changed while you were editing/);
  expect(within(conflict.parentElement!).getByText('Theirs')).toBeVisible();
  expect(screen.queryByText('Save instructions')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: choice }));
  expect(instructions()).toHaveValue(text);
  if (!sent) return expect(screen.getByText('Save instructions')).toBeDisabled();
  fake.save.mockResolvedValueOnce({ ...directory, revision: 5, projectInstructions: sent });
  fireEvent.click(screen.getByText('Save instructions'));
  await screen.findByText('Saved');
  expect(fake.save).toHaveBeenLastCalledWith(
    42231,
    'p',
    expect.objectContaining({ revision: 4, projectInstructions: sent }),
  );
});

it('adds and removes notes that a private project keeps on this Mac', async () => {
  show();
  await openSettings();
  const knowledge = screen.getByTestId('project-knowledge');
  fireEvent.change(within(knowledge).getByRole('textbox'), { target: { value: 'The launch date is 14 March.' } });
  fireEvent.click(within(knowledge).getByRole('button', { name: 'Add note' }));
  expect(await within(knowledge).findByText('The launch date is 14 March.')).toBeVisible();
  const start = () => fireEvent.click(screen.getByText('The launch date is 14 March.'));
  const field = () => screen.getByLabelText('Edit note');
  start();
  fireEvent.change(field(), { target: { value: 'Discard' } });
  fireEvent.keyDown(field(), { key: 'Escape' });
  start();
  expect(field()).toHaveValue('The launch date is 14 March.');
  fireEvent.change(field(), { target: { value: '21 March' } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  await screen.findByText('21 March');
  leave();
  await openSettings();
  fireEvent.click(screen.getByRole('button', { name: 'Remove note: 21 March' }));
  fireEvent.click(await screen.findByTestId('project-knowledge-confirm-confirm'));
  await waitFor(() => expect(within(screen.getByTestId('project-knowledge')).queryByRole('list')).toBeNull());
});

it('shows the fixed folder for an existing path project instead of offering an unsupported folder edit', async () => {
  show();
  await openSettings();
  expect(screen.getByText('/studio/northwind')).toBeVisible();
  expect(screen.queryByTestId('project-folder-add')).toBeNull();
  expect(fake.folders).not.toHaveBeenCalled();
});

it('edits the person’s own instructions and memory apart from the project’s', async () => {
  show();
  await openSettings();
  expect(screen.queryByText('My instructions')).toBeNull();
  showTab('Bots');
  fireEvent.click(await screen.findByTestId('bot-row-atlas-open'));
  fireEvent.click(await screen.findByTestId('my-instructions-edit'));
  const mine = await screen.findByRole('textbox', { name: 'My instructions' });
  expect(mine).toHaveValue('Private');
  fireEvent.change(mine, { target: { value: 'Reasons first' } });
  fireEvent.keyDown(mine, { key: 'Escape' });
  expect(useConfirmBridge.getState().pending?.body).toBe('What you wrote here is not saved.');
  act(() => useConfirmBridge.getState().resolve(false));
  expect(mine).toHaveValue('Reasons first');
  fake.save.mockResolvedValueOnce({ ...directory, revision: 4, myInstructions: 'Reasons first' });
  fireEvent.click(screen.getByTestId('my-instructions-save'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('Reasons first')).toBeVisible();
  expect(fake.save).toHaveBeenCalledWith(42231, 'p', {
    revision: 3,
    projectInstructions: 'Team',
    myInstructions: 'Reasons first',
  });

  fireEvent.click(screen.getByTestId('project-memory-edit'));
  fireEvent.change(await screen.findByRole('textbox', { name: 'Memory' }), { target: { value: 'My own notes' } });
  fireEvent.click(screen.getByTestId('project-memory-save'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('My own notes')).toBeVisible();
  expect(fake.save).toHaveBeenCalledTimes(1);
});
