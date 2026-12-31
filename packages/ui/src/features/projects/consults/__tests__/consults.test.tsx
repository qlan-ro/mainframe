import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { app, bot, directory, fake } from '../../__tests__/home-harness';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

afterEach(() => vi.unstubAllGlobals());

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
  expect(screen.getByText('Needs you')).toBeVisible();
});

it('restores every credited answer after reopening Home, oldest first, and lets go of the settled sessions', async () => {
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
  expect(screen.getAllByLabelText(/^Reply from/).map((el) => el.getAttribute('aria-label'))).toEqual([
    'Reply from Finch',
    'Reply from Iris',
  ]);
  expect(screen.getByLabelText('Reply from Finch')).toHaveTextContent('@Finch Which date?');
  expect(screen.getByLabelText('Reply from Finch')).toHaveTextContent('Answer in older');
  expect([...fake.attached]).toEqual([]);
  expect(screen.queryByText(/Internal prompt/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open Finch’s session' }));
  expect(fake.open).toHaveBeenCalledWith('older');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('says a question failed when its bot broke off before writing anything', async () => {
  fake.brokeOff.add('older');
  fake.consults.mockResolvedValue([{ botId: 'finch', name: 'Finch', chatId: 'older', question: 'Which date?' }]);
  render(app());
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Failed');
  expect([...fake.attached]).toEqual([]);
});

const proposal = { id: 'h1', botId: 'finch', name: 'Finch', question: 'Check the launch dates', chatId: null } as const;

it('reviews a coordinator handoff inline, approves it once and stops the child from its receipt', async () => {
  fake.handoffs.mockResolvedValue([{ ...proposal, status: 'pending' }]);
  fake.decideHandoff.mockResolvedValue({ ...proposal, status: 'approved', chatId: 'child' });
  fake.running.add('child');
  render(app());
  const card = await screen.findByLabelText('Coordinator proposes asking Finch');
  expect(card).toHaveTextContent('Coordinator proposes asking Finch');
  expect(card).toHaveTextContent('Check the launch dates');
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  fireEvent.click(screen.getByTestId('handoff-approve-h1'));
  expect(await screen.findByLabelText('Reply from Finch')).toHaveTextContent('Answer in child');
  expect(fake.decideHandoff.mock.calls).toEqual([[42231, 'p', 'h1', 'approve', { homeChatId: 'home' }]]);
  expect(screen.queryByLabelText('Coordinator proposes asking Finch')).toBeNull();
  fireEvent.click(screen.getByTestId('consult-stop-child'));
  expect(fake.cancel).toHaveBeenCalledWith('child');
  expect(fake.consult).not.toHaveBeenCalled();
});

it('shows a declined handoff as declined and can still decline an approval that never started', async () => {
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
  fake.decideHandoff.mockResolvedValue({ ...proposal, id: 'h2', status: 'declined' });
  fireEvent.click(screen.getByTestId('handoff-decline-h2'));
  expect(await screen.findByTestId('handoff-declined')).toBeInTheDocument();
  expect(fake.decideHandoff).toHaveBeenLastCalledWith(42231, 'p', 'h2', 'decline', { homeChatId: 'home' });
  expect(fake.consult).not.toHaveBeenCalled();
});

it('leads from the answer back to the session that asked, by its title when it is listed', async () => {
  fake.chat = 'child';
  const first = render(app());
  await waitFor(() => expect(fake.list).toHaveBeenCalled());
  expect(screen.queryByTestId('consult-return')).toBeNull();
  first.unmount();
  fake.askedBy = 'ordinary';
  const untitled = render(app());
  expect(screen.getByText('Private question from another session')).toBeVisible();
  fake.threads = [{ id: 'ordinary', title: 'Launch plan', custom: { projectId: 'p' } }];
  untitled.unmount();
  render(app());
  expect(screen.getByText('Private question from “Launch plan”')).toBeVisible();
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: { id: 'ordinary', projectId: 'p' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Back to session' }));
  await waitFor(() => expect(fake.openOn).toHaveBeenCalledWith(getActiveDaemon().id, 'ordinary', expect.any(Function)));
});

it.each([
  ['listed', [{ id: 'ordinary', title: 'Launch plan', custom: { projectId: 'p' } }]],
  ['not listed', []],
])('leads from the answer of a bot without a project back to a session in a project that is %s', async (_, threads) => {
  Object.assign(fake, { chat: 'scratch-answer', askedBy: 'ordinary', threads });
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: { id: 'ordinary', projectId: 'p' } }));
  render(app());
  fireEvent.click(await screen.findByRole('button', { name: 'Back to session' }));
  await waitFor(() => expect(fake.openOn).toHaveBeenCalledWith(getActiveDaemon().id, 'ordinary', expect.any(Function)));
});
