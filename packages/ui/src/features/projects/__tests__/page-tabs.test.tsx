import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { emitUserSent } from '@/features/chat/controller/user-sent';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { app, bot, directory, fake } from './home-harness';

const shownTab = () => screen.queryByRole('tab', { selected: true })?.textContent;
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

it('opens Home on Overview and leads its assistant’s icon to memory, a coordinator’s to its bots', async () => {
  const user = userEvent.setup();
  const { unmount } = render(app());
  const icon = await screen.findByRole('button', { name: 'Atlas memory and settings' });
  await user.click(icon);
  expect(await screen.findByRole('tab', { name: 'Bots', selected: true })).toBeVisible();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(icon).toHaveFocus());
  unmount();

  fake.chat = 'scratch-assistant';
  const assistant = { ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' };
  fake.list.mockResolvedValue({ ...directory, bots: [assistant] });
  render(app());
  expect(await screen.findByRole('region', { name: 'Home' })).toBeVisible();
  expect(shownTab()).toBe('Overview');
  await user.click(screen.getByRole('button', { name: 'Memory' }));
  expect(await screen.findByRole('dialog', { name: 'Private memory' })).toBeVisible();
});
