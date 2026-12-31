import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  expect(await screen.findByText('Ask Northwind')).toBeVisible();
  expect(screen.queryByLabelText('Project overview')).toBeNull();
  fake.chat = 'scratch-unrelated';
  rerender(app());
  expect(screen.queryByTestId('home-overview')).toBeNull();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

function openMyWork() {
  fake.chat = 'scratch-assistant';
  fake.list.mockResolvedValue({
    ...directory,
    bots: [{ ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' }],
  });
  return render(app());
}

it('hands only the typed text to the chosen project once and reopens the result in Home', async () => {
  fake.personalHandoffs.send.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ chatId: 'child' });
  const { unmount } = openMyWork();
  const ask = await screen.findByText('Ask Northwind');
  fireEvent.click(screen.getByTestId('handoff-continue'));
  fireEvent.click(ask);
  await waitFor(() => expect(fake.personalHandoffs.send).toHaveBeenCalledTimes(1));
  fireEvent.click(ask);
  await waitFor(() => expect(fake.open).toHaveBeenCalledWith('child'));
  const request = { requestId: expect.any(String), homeChatId: 'scratch-assistant', projectId: 'p' };
  expect(fake.personalHandoffs.send.mock.calls[0]).toEqual([
    42231,
    { ...request, mode: 'continue', text: 'Which date?' },
  ]);
  expect(fake.personalHandoffs.send.mock.calls[1]).toEqual(fake.personalHandoffs.send.mock.calls[0]);
  unmount();
  fake.personalHandoffs.list.mockResolvedValue([
    {
      projectId: 'p',
      projectName: 'Northwind',
      botName: 'Coordinator',
      chatId: 'child',
      mode: 'ask',
      text: 'Which date?',
    },
  ]);
  openMyWork();
  expect(await screen.findByLabelText('Reply from Coordinator in Northwind')).toHaveTextContent('Answer in child');
  expect(fake.personalHandoffs.list).toHaveBeenLastCalledWith(42231, 'scratch-assistant');
});

it.each([
  ['access was revoked', null],
  ['access is still being checked', undefined],
])('forwards nothing to a Cloud project when %s', async (_, access) => {
  fake.bound.mockReturnValue(true);
  fake.access.mockReturnValue(access);
  openMyWork();
  fireEvent.click(await screen.findByText('Ask Northwind'));
  await waitFor(() => expect(fake.access).toHaveBeenCalledWith('p'));
  expect(fake.personalHandoffs.send).not.toHaveBeenCalled();
});

it('distinguishes handoff modes with the same project and message after reopening Home', async () => {
  const request = { projectId: 'p', projectName: 'Northwind', botName: 'Coordinator', text: 'Which date?' };
  fake.personalHandoffs.list.mockResolvedValue(
    ['ask', 'continue', 'delegate'].map((mode) => ({
      ...request,
      mode,
      chatId: mode,
    })),
  );
  openMyWork();
  fireEvent.keyDown(await screen.findByText('3 requests'), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: /Delegate · Coordinator in Northwind · Which date/ }));
  expect(await screen.findByLabelText('Reply from Coordinator in Northwind')).toHaveTextContent('Answer in delegate');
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
