import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { emitUserSent } from '@/features/chat/controller/user-sent';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { useProjectSettings } from '../project-settings-store';
import { app, bot, directory, fake } from './home-harness';

const view = () => within(screen.getByRole('tablist', { name: 'View' }));
const shownTab = () => view().queryByRole('tab', { selected: true })?.textContent;
const offline = () => Promise.reject(new Error('offline'));

it.each<[string, { tasks?: () => Promise<unknown>; drafts?: () => Promise<unknown> }, string]>([
  ['nothing', {}, 'Chat'],
  ['only finished tasks', { tasks: async () => [{ id: 't', title: 'Done', status: 'done' }] }, 'Chat'],
  ['an open task', { tasks: async () => [{ id: 't', title: 'Plan', status: 'open' }] }, 'Overview'],
  ['a private draft', { drafts: async () => [{ id: 'd', title: 'Brief', projectId: fake.project }] }, 'Overview'],
  ['tasks that fail to load', { tasks: offline }, 'Overview'],
  ['drafts that fail to load', { drafts: offline }, 'Overview'],
])('opens a project with %s on the right tab', async (name, { tasks, drafts }, expected) => {
  fake.project = `start with ${name}`;
  fake.tasks.mockImplementation(tasks ?? (async () => []));
  fake.drafts.mockImplementation(drafts ?? (async () => []));
  render(app());
  if (expected === 'Chat') await waitFor(() => expect(shownTab()).toBe('Chat'));
  else expect(await screen.findByRole('region', { name: 'Project overview' })).toBeVisible();
  expect(shownTab()).toBe(expected);
});

it('shows the answer in Chat after sending from Overview, and loses neither the draft nor the page', async () => {
  const user = userEvent.setup();
  render(app());
  const overview = await screen.findByRole('region', { name: 'Project overview' });
  const box = screen.getByLabelText('Message');
  await user.type(box, 'Half a thought');
  overview.scrollTop = 120;

  act(() => emitUserSent(['another-chat']));
  expect(shownTab()).toBe('Overview');
  act(() => emitUserSent([fake.chat]));
  expect(shownTab()).toBe('Chat');
  expect(overview.closest('[inert]')).not.toBeNull();

  await user.click(screen.getByRole('tab', { name: 'Overview' }));
  expect(screen.getByRole('region', { name: 'Project overview' })).toBe(overview);
  expect(overview.closest('[inert]')).toBeNull();
  expect(overview.scrollTop).toBe(120);
  expect(screen.getByLabelText('Message')).toBe(box);
  expect(box).toHaveValue('Half a thought');
});

it('shows the conversation while Find is open and returns to the chosen tab after', async () => {
  render(app());
  await screen.findByRole('region', { name: 'Project overview' });
  act(() => useFindInChatStore.getState().open());
  expect(shownTab()).toBe('Chat');
  act(() => useFindInChatStore.getState().close());
  expect(shownTab()).toBe('Overview');
});

it('leaves Project settings for the tab the person picks, the one they came from included', async () => {
  const user = userEvent.setup();
  render(app());
  const overview = await screen.findByRole('region', { name: 'Project overview' });
  for (const name of ['Overview', 'Chat']) {
    act(() => useProjectSettings.getState().open(fake.project));
    expect(await screen.findByRole('region', { name: 'Project settings' }, { timeout: 5000 })).toBeVisible();
    expect(shownTab()).toBeUndefined();
    await user.click(view().getByRole('tab', { name }));
    expect(screen.queryByRole('region', { name: 'Project settings' })).toBeNull();
    expect(shownTab()).toBe(name);
  }
  expect(overview).toBeInTheDocument();
});

it('opens Home on Overview, with its assistant’s memory in the header', async () => {
  fake.chat = 'scratch-assistant';
  const assistant = { ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' };
  fake.list.mockResolvedValue({ ...directory, bots: [assistant] });
  render(app());
  expect(await screen.findByRole('region', { name: 'Home' })).toBeVisible();
  expect(shownTab()).toBe('Overview');
  await userEvent.click(screen.getByRole('button', { name: 'Memory' }));
  expect(await screen.findByRole('dialog', { name: 'Memory' })).toBeVisible();
});
