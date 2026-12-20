import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { app, bot, directory, fake } from './home-harness';

it('keeps the overview alongside Home and leaves direct specialist sessions separate', async () => {
  const { rerender } = render(app());
  await screen.findByText('Ask Finch');
  expect(await screen.findByText('Private brief')).toBeVisible();
  expect(screen.getByText('Needs attention')).toBeVisible();
  fake.chat = 'specialist';
  rerender(app());
  expect(screen.getByRole('region', { name: 'Conversation with Finch' })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Finch · Northwind' })).toBeVisible();
  expect(screen.queryByText('Needs attention')).not.toBeInTheDocument();
  expect(screen.queryByText('Ask Finch')).not.toBeInTheDocument();
  fake.chat = 'regular';
  rerender(app());
  expect(screen.queryByTestId('bot-workspace')).not.toBeInTheDocument();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

it('keeps a failed edit in place and saves both scopes using the original revision', async () => {
  fake.save.mockRejectedValueOnce(new Error('Revision changed')).mockResolvedValueOnce(directory);
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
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
it('does not send if a specialist became shared after selection', async () => {
  render(app());
  const ask = await screen.findByText('Ask Finch');
  fake.list.mockResolvedValueOnce({ ...directory, bots: [{ ...bot, shared: true }] });
  fireEvent.click(ask);
  await waitFor(() => expect(fake.list).toHaveBeenCalledTimes(2));
  expect(fake.consult).not.toHaveBeenCalled();
});
it('retries the same request after a lost response and leaves the overview visible', async () => {
  fake.consult.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ chatId: 'child' });
  render(app());
  const ask = await screen.findByText('Ask Finch');
  fireEvent.click(ask);
  await waitFor(() => expect(fake.consult).toHaveBeenCalledTimes(1));
  fireEvent.click(ask);
  await screen.findByText('Answer in child');
  expect(fake.consult.mock.calls[0]).toEqual([
    42231,
    'p',
    'finch',
    { requestId: expect.any(String), homeChatId: 'home', question: 'Which date?' },
  ]);
  expect(fake.consult.mock.calls[1]).toEqual(fake.consult.mock.calls[0]);
  expect(screen.getByText('Needs attention')).toBeVisible();
});
it('shows the fixed folder for an existing path project instead of submitting an unsupported folder edit', async () => {
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
  fireEvent.mouseDown(screen.getByTestId('project-folders'), { button: 0 });
  expect(await screen.findByText('/studio/northwind')).toBeVisible();
  expect(screen.queryByText('Save folders')).toBeNull();
  expect(fake.folders).not.toHaveBeenCalled();
});

it('keeps Today with the personal assistant when reopening and out of ordinary scratch chats', async () => {
  fake.chat = 'scratch-assistant';
  fake.list.mockResolvedValue({
    ...directory,
    bots: [{ ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' }],
  });
  const { rerender } = render(app());
  expect(await screen.findByTestId('my-work')).toBeVisible();
  expect(await screen.findByText('Ask Northwind')).toBeVisible();
  expect(screen.queryByLabelText('Project overview')).toBeNull();
  fake.chat = 'scratch-unrelated';
  rerender(app());
  expect(screen.queryByTestId('my-work')).toBeNull();
  expect(screen.getByText('Ordinary chat')).toBeVisible();
});

it('restores credited answers after reopening Home and attaches only the selected child', async () => {
  const { rerender } = render(app());
  await screen.findByText('Ask Finch');
  fake.chat = 'specialist';
  rerender(app());
  fake.consults.mockResolvedValue([
    { botId: 'iris', name: 'Iris', chatId: 'newer', question: 'What changed?' },
    { botId: 'finch', name: 'Finch', chatId: 'older', question: 'Which date?' },
  ]);
  fake.chat = 'home';
  rerender(app());
  expect(await screen.findByLabelText('Reply from Iris')).toHaveTextContent('Answer in newer');
  expect(fake.consults).toHaveBeenLastCalledWith(42231, 'p', 'home');
  expect([...fake.attached]).toEqual(['newer']);
  fireEvent.keyDown(screen.getByText('2 consults'), { key: 'Enter' });
  fireEvent.click(await screen.findByText('Finch · Which date?'));
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Answer in older');
  expect([...fake.attached]).toEqual(['older']);
  expect(screen.queryByText(/Internal prompt/)).toBeNull();
  fireEvent.click(screen.getByTestId('project-consult'));
  expect(fake.open).toHaveBeenCalledWith('older');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('separates personal instructions from team settings and keeps private memory out of both', async () => {
  render(app());
  fireEvent.click(await screen.findByLabelText('Project settings'));
  expect(screen.queryByLabelText('My instructions')).not.toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Bots' }), { button: 0 });
  expect(await screen.findByLabelText('My instructions')).toHaveValue('Private');
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  fireEvent.change(await screen.findByLabelText('Memory for this project'), { target: { value: 'My own notes' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByLabelText('Project settings'));
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Private memory' }), { button: 0 });
  expect(await screen.findByLabelText('Memory for this project')).toHaveValue('My own notes');
  expect(fake.save).not.toHaveBeenCalled();
});

const proposal = { id: 'h1', botId: 'finch', name: 'Finch', question: 'Check the launch dates', chatId: null } as const;
it('reviews a coordinator handoff inline, approves it once and stops the child from its receipt', async () => {
  fake.handoffs.mockResolvedValue([{ ...proposal, status: 'pending' }]);
  fake.decideHandoff.mockResolvedValue({ ...proposal, status: 'approved', chatId: 'child' });
  fake.running.add('child');
  render(app());
  const card = await screen.findByLabelText('Proposed handoff to Finch');
  expect(card).toHaveTextContent('Atlas proposes asking Finch');
  expect(card).toHaveTextContent('Check the launch dates');
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Answer in child');
  expect(fake.decideHandoff.mock.calls).toEqual([[42231, 'p', 'h1', 'approve', 'home']]);
  expect(screen.queryByLabelText('Proposed handoff to Finch')).toBeNull();
  fireEvent.click(screen.getByTestId('consult-stop-child'));
  expect(fake.cancel).toHaveBeenCalledWith('child');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('shows a declined handoff as declined and offers only a retry for an approval that never started', async () => {
  fake.handoffs.mockResolvedValue([{ ...proposal, status: 'pending' }]);
  fake.decideHandoff.mockResolvedValue({ ...proposal, status: 'declined' });
  const { unmount } = render(app());
  fireEvent.click(await screen.findByTestId('handoff-decline-h1'));
  expect(await screen.findByTestId('handoff-declined')).toHaveTextContent(
    'You declined asking Finch: Check the launch dates',
  );
  expect(screen.queryByTestId('handoff-approve-h1')).toBeNull();
  unmount();
  fake.handoffs.mockResolvedValue([{ ...proposal, id: 'h2', status: 'approved' }]);
  render(app());
  expect(await screen.findByTestId('handoff-approve-h2')).toHaveTextContent('Try again');
  expect(screen.queryByTestId('handoff-decline-h2')).toBeNull();
  expect(fake.consult).not.toHaveBeenCalled();
});

function openMyWork() {
  fake.chat = 'scratch-assistant';
  fake.list.mockResolvedValue({
    ...directory,
    bots: [{ ...bot, coordinator: true, chatId: fake.chat, name: 'Personal assistant' }],
  });
  return render(app());
}

it('hands only the typed text to the chosen project once and reopens the result in My Work', async () => {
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
    { projectId: 'p', projectName: 'Northwind', botName: 'Atlas', chatId: 'child', mode: 'ask', text: 'Which date?' },
  ]);
  openMyWork();
  expect(await screen.findByLabelText('Reply from Atlas in Northwind')).toHaveTextContent('Answer in child');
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

it('distinguishes handoff modes with the same project and message after reopening My Work', async () => {
  const request = { projectId: 'p', projectName: 'Northwind', botName: 'Atlas', text: 'Which date?' };
  fake.personalHandoffs.list.mockResolvedValue(
    ['ask', 'continue', 'delegate'].map((mode) => ({
      ...request,
      mode,
      chatId: mode,
    })),
  );
  openMyWork();
  fireEvent.keyDown(await screen.findByText('3 handoffs'), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: /Delegate · Atlas in Northwind · Which date/ }));
  expect(await screen.findByLabelText('Reply from Atlas in Northwind')).toHaveTextContent('Answer in delegate');
});

it('shows a worker-captured draft when the Home turn finishes without reopening the project', async () => {
  fake.running.add('home');
  fake.drafts.mockResolvedValue([]);
  const { rerender } = render(app());
  expect(await screen.findByText('No private drafts')).toBeVisible();
  fake.drafts.mockResolvedValue([{ id: 'invitation', projectId: 'p', title: 'Show invitation' }]);
  fake.running.delete('home');
  rerender(app());
  expect(await screen.findByRole('button', { name: /Show invitation/ })).toBeVisible();
});
