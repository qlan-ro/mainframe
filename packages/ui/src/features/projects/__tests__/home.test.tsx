import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { app, bot, directory, fake } from './home-harness';

it('keeps the overview alongside Home, and lets every session but a bot’s own ask that bot', async () => {
  const { rerender } = render(app());
  await screen.findByText('Ask Finch');
  expect(await screen.findByText('Private brief')).toBeVisible();
  expect(screen.getByText('Needs you')).toBeVisible();
  fake.chat = 'specialist';
  rerender(app());
  expect(screen.getByRole('region', { name: 'Chat with Finch' })).toBeVisible();
  expect(screen.queryByRole('tab', { name: 'Overview' })).not.toBeInTheDocument();
  expect(screen.queryByText('Needs you')).not.toBeInTheDocument();
  expect(screen.queryByText('Ask Finch')).not.toBeInTheDocument();
  fake.chat = 'regular';
  rerender(app());
  expect(screen.queryByTestId('bot-workspace')).not.toBeInTheDocument();
  expect(screen.getByText('Ask Finch')).toBeVisible();
});

it('keeps the Home overview with the personal assistant when reopening and out of ordinary scratch chats', async () => {
  fake.chat = 'scratch-assistant';
  fake.list.mockResolvedValue({
    ...directory,
    bots: [{ ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' }],
  });
  const { rerender } = render(app());
  expect(await screen.findByTestId('home-overview')).toBeVisible();
  expect(await screen.findByText(/^Ask/)).toBeVisible();
  expect(screen.queryByLabelText('Project overview')).toBeNull();
  fake.chat = 'scratch-unrelated';
  rerender(app());
  expect(screen.queryByTestId('home-overview')).toBeNull();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

it('shows a worker-captured draft when the Home turn finishes without reopening the project', async () => {
  fake.project = 'captured';
  fake.running.add('home');
  fake.drafts.mockResolvedValue([{ id: 'brief', projectId: 'captured', title: 'Private brief' }]);
  const { rerender } = render(app());
  expect(await screen.findByText('Private brief')).toBeVisible();
  fake.drafts.mockResolvedValue([{ id: 'invitation', projectId: 'captured', title: 'Show invitation' }]);
  fake.running.delete('home');
  rerender(app());
  expect(await screen.findByRole('button', { name: /Show invitation/ })).toBeVisible();
});
