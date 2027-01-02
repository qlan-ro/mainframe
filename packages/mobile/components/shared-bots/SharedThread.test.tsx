import { Stack, openRow, sheet, signIn, world } from './__tests__/fixture';
import { setStringAsync } from 'expo-clipboard';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppState } from 'react-native';
import { readAloud } from '../../lib/voice/read-aloud';
import { BOT_HOST } from './fake-cloud';

vi.mock('../ui/spin', () => ({ Spin: () => null }));

it('sends in your own direct chat behind the audience notice and retries with the same request ID', async () => {
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(
    await screen.findByText('Everyone with access to Studio worker: Olivia and James can read this chat.'),
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('Message Atlas'), { target: { value: 'Check the build' } });
  world.cloud.state.dropReplies = 2;
  // The draft is drawn once the composer has subscribed to it, which can be after its first paint.
  fireEvent.click(await screen.findByRole('button', { name: 'Send message' }));
  expect(await screen.findByTestId('shared-bot-send-error')).toBeVisible();
  expect(screen.getByLabelText('Message Atlas')).toHaveValue('Check the build');
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(screen.getByLabelText('Message Atlas')).toHaveValue(''));
  const sends = world.cloud.state.calls.filter((c) => c.url === `${BOT_HOST}/shared-bot/messages`);
  expect(sends).toHaveLength(3);
  expect(sends[0]?.body?.audienceRevision).toBe(3);
  expect(new Set(sends.map((c) => c.body?.requestId)).size).toBe(1);
  expect(sends.every((c) => c.body?.kind === 'direct' && c.auth?.startsWith('Bearer ticket-'))).toBe(true);
  expect(await within(await screen.findByTestId('fake-page')).findAllByText('Check the build')).toHaveLength(1);
});

it('shows answers in the app’s transcript, and copies, reads and quotes them from its sheet', async () => {
  world.cloud.state.sessions.push({
    id: 'mine',
    membershipId: 'm-james',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: false,
    waiting: false,
    rows: [
      { role: 'user', text: 'Deploy staging', complete: true },
      { role: 'assistant', text: '**Done**', complete: true },
    ],
  });
  const view = await signIn();
  expect(await screen.findByText('Your chat')).toBeVisible();
  await openRow(/Shared bot · Your chat/);
  view.rerender(<Stack />);
  expect(await within(await screen.findByTestId('fake-page')).findByText('**Done**')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Actions of **Done**' }));
  const [{ options }, choose] = sheet.mock.lastCall!;
  const pick = (label: string) => act(async () => choose(options.indexOf(label)));
  await pick('Copy message');
  expect(setStringAsync).toHaveBeenLastCalledWith('Done');
  await pick('Copy as Markdown');
  expect(setStringAsync).toHaveBeenLastCalledWith('**Done**');
  await pick('Read aloud');
  expect(readAloud).toHaveBeenCalledWith('atlas', '**Done**');
  await pick('Quote into composer');
  expect(screen.getByLabelText('Message Atlas')).toHaveValue('> **Done**\n\n');
});

it('shows a peer’s run read-only without send, stop or approval controls', async () => {
  world.cloud.state.sessions.push({
    id: 'olivia-1',
    membershipId: 'm-olivia',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: true,
    permission: { id: 'ask1', toolName: 'Bash' },
    rows: [{ role: 'user', text: 'Deploy staging', complete: true }],
  });
  const view = await signIn();
  await openRow(/Chat · Started by Olivia · Read only/);
  view.rerender(<Stack />);
  expect(await screen.findByText('Deploy staging')).toBeVisible();
  expect(screen.getByTestId('shared-bot-readonly')).toHaveTextContent('Started by Olivia · Read only');
  expect(screen.getByText('Waiting for Olivia to answer a request from the bot.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Actions of Deploy staging' }));
  expect(sheet.mock.lastCall![0].options).toEqual(['Copy message', 'Copy as Markdown', 'Read aloud', 'Cancel']);
  for (const name of ['Stop', 'Allow once', 'Deny', 'Send message'])
    expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  expect(world.cloud.state.calls.filter((c) => c.url.startsWith(BOT_HOST) && c.method === 'POST')).toHaveLength(0);
});

it('marks the question whose run was stopped', async () => {
  world.cloud.state.sessions.push({
    id: 'olivia-1',
    membershipId: 'm-olivia',
    kind: 'direct',
    updatedAt: '2026-12-19T09:00:00Z',
    running: false,
    waiting: false,
    rows: [
      { role: 'user', text: 'Deploy staging', complete: true, stopped: true },
      { role: 'user', text: 'Deploy production', complete: true },
    ],
  });
  const view = await signIn();
  await openRow(/Chat · Started by Olivia · Read only/);
  view.rerender(<Stack />);
  expect(await screen.findByTestId('row-0')).toHaveTextContent('Stopped');
  expect(screen.getByTestId('row-1')).not.toHaveTextContent('Stopped');
});

it('shows the initiator what the tool would run with, sends the answer given in the chat, and stops the run', async () => {
  let release!: () => void;
  world.cloud.state.hold = new Promise<void>((resolve) => (release = resolve));
  world.cloud.state.sessions.push({
    id: 'consult-1',
    membershipId: 'm-james',
    kind: 'consult',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: true,
    permission: { id: 'ask1', toolName: 'Bash' },
    rows: [],
  });
  const view = await signIn();
  await openRow(/Consult · Started by you/);
  view.rerender(<Stack />);
  expect(await screen.findByText('You asked Atlas this from a session.')).toBeVisible();
  expect(await screen.findByTestId('request')).toHaveTextContent('Bash loading');
  release();
  expect(await screen.findByText(/"command":"rm -rf build"/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
  await waitFor(() => expect(screen.queryByTestId('request')).toBeNull());
  const decision = world.cloud.state.calls.find((c) => c.url.endsWith('/consult-1/permission') && c.method === 'POST');
  expect(decision?.body).toEqual({ permissionId: 'ask1', decision: 'allow' });
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
});

it('lets the project owner stop a teammate’s run, and answer nothing in it', async () => {
  world.cloud.state.sessions.push({
    id: 'consult-2',
    membershipId: 'm-olivia',
    kind: 'consult',
    updatedAt: '2026-12-19T09:00:00Z',
    running: true,
    waiting: true,
    canStop: true,
    rows: [{ role: 'user', text: 'Ship it', complete: true }],
  });
  const view = await signIn();
  await openRow(/Consult · Started by Olivia/);
  view.rerender(<Stack />);
  expect(await screen.findByText('Waiting for Olivia to answer a request from the bot.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Allow once' })).toBeNull();
  expect(screen.getByTestId('shared-bot-readonly')).toHaveTextContent('but you can stop this run');
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
});

it('closes the conversation and drops its draft when access to the bot ends', async () => {
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  fireEvent.change(await screen.findByLabelText('Message Atlas'), { target: { value: 'secret plan' } });
  world.cloud.state.botAccess = false;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(await screen.findByText('You no longer have access to this shared bot. Go back to Projects.')).toBeVisible();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  world.cloud.state.botAccess = true;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(await screen.findByLabelText('Message Atlas')).toHaveValue('');
});

it('names only the chosen people as readers of a bot meant for them', async () => {
  world.cloud.state.bot = { audience: 'selected', membershipIds: ['m-james'] };
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(await screen.findByText('Olivia and James can read this chat.')).toBeVisible();
});

it('keeps a removed bot’s conversation open to read, and lists it under Projects', async () => {
  const updatedAt = '2026-12-19T09:00:00Z';
  const rows = [{ role: 'user' as const, text: 'Deploy staging', complete: true }];
  world.cloud.state.sessions.push({
    id: 'mine',
    membershipId: 'm-james',
    kind: 'direct',
    updatedAt,
    running: false,
    waiting: false,
    rows,
  });
  const view = await signIn();
  await openRow(/^Garden, Atlas, Shared bot/);
  view.rerender(<Stack />);
  expect(await screen.findByLabelText('Message Atlas')).toBeVisible();
  world.cloud.state.removed = true;
  await act(async () => (AppState as unknown as { emit: (s: string) => void }).emit('active'));
  expect(await screen.findByText('The project owner removed Atlas. You can still read this chat.')).toBeVisible();
  expect(await screen.findByText('Deploy staging')).toBeVisible();
  expect(screen.queryByLabelText('Message Atlas')).toBeNull();
  expect(await screen.findByRole('button', { name: /Atlas, Removed · Chat · Started by you/ })).toBeVisible();
});
