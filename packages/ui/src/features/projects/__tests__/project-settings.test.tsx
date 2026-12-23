import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useProjectSettings } from '../project-settings-store';
import { app, directory, fake } from './home-harness';

async function openSettings() {
  await screen.findByRole('region', { name: 'Project overview' });
  act(() => useProjectSettings.getState().open('p'));
}

it('keeps a failed edit in place and saves both scopes using the original revision', async () => {
  fake.save.mockRejectedValueOnce(new Error('Revision changed')).mockResolvedValueOnce(directory);
  render(app());
  await openSettings();
  const input = screen.getByLabelText('Project instructions');
  fireEvent.change(input, { target: { value: 'Use British spelling' } });
  fireEvent.click(screen.getByText('Save instructions'));
  await screen.findByText('Revision changed');
  expect(input).toHaveValue('Use British spelling');
  expect(fake.save).toHaveBeenCalledWith(42231, 'p', {
    revision: 3,
    projectInstructions: 'Use British spelling',
    myInstructions: 'Private',
  });
});

it('shows the fixed folder for an existing path project instead of submitting an unsupported folder edit', async () => {
  render(app());
  await openSettings();
  fireEvent.mouseDown(screen.getByTestId('project-folders'), { button: 0 });
  expect(await screen.findByText('/studio/northwind')).toBeVisible();
  expect(screen.queryByText('Save folders')).toBeNull();
  expect(fake.folders).not.toHaveBeenCalled();
});

it('separates personal instructions from team settings and keeps private memory out of both', async () => {
  render(app());
  await openSettings();
  expect(screen.queryByLabelText('My instructions')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Bots' }), { button: 0 });
  expect(await screen.findByLabelText('My instructions')).toHaveValue('Private');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  fireEvent.change(await screen.findByLabelText('Memory for this project'), { target: { value: 'My own notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await openSettings();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  expect(await screen.findByLabelText('Memory for this project')).toHaveValue('My own notes');
  expect(fake.save).not.toHaveBeenCalled();
});
