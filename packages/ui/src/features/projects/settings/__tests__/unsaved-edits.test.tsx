/** Text typed over a saved one on the General page, and what becomes of it when the person leaves. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useConfirmBridge } from '@/lib/confirm-bridge';
import { useProjectSettings } from '../../project-settings-store';
import { resetNet, showSettings } from './worker-net';

vi.mock('@/lib/host', () => ({ getHost: () => ({ daemons: { list: async () => [], getToken: async () => null } }) }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const NOTES = 'mf:local-knowledge:' + JSON.stringify([null, 'local', 'p']);
const keep = (...notes: string[]) => localStorage.setItem(NOTES, JSON.stringify(notes));
const field = () => screen.getByLabelText('Edit note');
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const show = async (tab: 'general' | 'bots') => act(async () => useProjectSettings.setState({ tab }));

beforeEach(() => {
  resetNet();
  keep('The launch is in March', 'Prices are in cents');
  useProjectSettings.setState({ tab: 'general' });
});
afterEach(() => {
  fireEvent.keyDown(screen.queryByLabelText(/^(Edit note|Your unsaved note)$/) ?? document.body, { key: 'Escape' });
  vi.unstubAllGlobals();
});

it('reopens a note with what was typed, until it is saved or cancelled', async () => {
  const first = showSettings();
  await userEvent.click(await screen.findByText('The launch is in March'));
  expect(field()).toHaveFocus();
  type('The launch is in April');
  await show('bots');
  expect(screen.queryByLabelText('Edit note')).toBeNull();
  await show('general');
  expect(field()).toHaveValue('The launch is in April');

  first.unmount();
  showSettings();
  await waitFor(() => expect(field()).toHaveValue('The launch is in April'));
  await userEvent.type(field(), '{Escape}');
  expect(await screen.findByText('The launch is in March')).toHaveFocus();
  await show('bots');
  await show('general');
  expect(screen.queryByLabelText('Edit note')).toBeNull();
});

it('asks before another note takes the place of an unsaved edit', async () => {
  showSettings();
  await userEvent.click(await screen.findByText('The launch is in March'));
  type('The launch is in April');
  await userEvent.click(screen.getByText('Prices are in cents'));
  expect(useConfirmBridge.getState().pending?.title).toBe('Discard changes?');
  await act(async () => useConfirmBridge.getState().resolve(false));
  expect(field()).toHaveValue('The launch is in April');

  await userEvent.click(screen.getByText('Prices are in cents'));
  await act(async () => useConfirmBridge.getState().resolve(true));
  expect(field()).toHaveValue('Prices are in cents');
  await userEvent.click(screen.getByText('The launch is in March'));
  expect(useConfirmBridge.getState().pending).toBeNull();
  expect(field()).toHaveValue('The launch is in March');
});

it('says that another note has the same text, and returns to the note once it is saved', async () => {
  showSettings();
  await userEvent.click(await screen.findByText('The launch is in March'));
  type('Prices are in cents');
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(await screen.findByRole('alert')).toHaveTextContent('Another note already says this.');
  type('The launch is in May');
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(await screen.findByText('The launch is in May')).toHaveFocus();
});

it('offers what was typed over a note that is gone as a new note', async () => {
  const first = showSettings();
  await userEvent.click(await screen.findByText('The launch is in March'));
  type('The launch is in April');
  first.unmount();
  keep('Prices are in cents');
  showSettings();
  expect(await screen.findByLabelText('Your unsaved note')).toHaveValue('The launch is in April');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'The launch is in April' })).toBeVisible();
  expect(screen.queryByLabelText('Your unsaved note')).toBeNull();
  expect(JSON.parse(localStorage.getItem(NOTES)!)).toEqual(['Prices are in cents', 'The launch is in April']);
});

it('keeps an unsaved project name while the person is elsewhere', async () => {
  showSettings();
  const name = () => screen.getByLabelText('Project name');
  await screen.findByLabelText('Project name');
  fireEvent.change(name(), { target: { value: 'Southwind' } });
  await show('bots');
  await show('general');
  expect(name()).toHaveValue('Southwind');
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(name()).toHaveValue('Northwind');
});
