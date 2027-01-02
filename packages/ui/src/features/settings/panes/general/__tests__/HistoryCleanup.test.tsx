import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
import { HistoryCleanup } from '../HistoryCleanup';

afterEach(() => {
  vi.restoreAllMocks();
  takeStash('offloaded');
  localStorage.clear();
  useRecentChats.setState(useRecentChats.getInitialState(), true);
  useDraftContent.setState({ byThread: {} });
});

async function openCleanup() {
  const user = userEvent.setup();
  const calls: { path: string; body: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ path: new URL(String(url)).pathname, body });
    const chats = body.scope === 'archived' ? 2 : 0;
    return Response.json({
      success: true,
      data: {
        chats,
        archived: chats,
        delegated: 0,
        runs: 0,
        todos: body.scope === 'todos' ? 3 : 0,
        attachments: body.scope === 'todos' ? 4 : 0,
        preview: body.scope,
      },
    });
  });
  render(
    <>
      <HistoryCleanup port={9999} />
      <ConfirmDialogHost />
    </>,
  );
  expect(calls).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Clean up…' }));
  await screen.findByRole('checkbox', { name: 'Archived sessions' });
  return { user, calls };
}

it('deletes nothing until a kind is ticked, then leaves out sessions opened since the count', async () => {
  const { user, calls } = await openCleanup();
  const deletes = () => calls.filter((c) => c.path.endsWith('/delete'));
  expect(screen.queryByText('Ended sessions')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Delete 0 items' }));
  expect(deletes()).toHaveLength(0);
  await user.click(screen.getByRole('checkbox', { name: 'Archived sessions' }));
  await user.click(screen.getByRole('checkbox', { name: 'Completed tasks' }));
  const question = 'This deletes 2 archived sessions and 3 completed tasks with 4 attached files. You can’t undo it.';
  expect(screen.getByText(question)).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    /Project files, worktrees and provider transcripts stay/,
  );
  useRecentChats.setState({ chats: [{ workerId: 'local', id: 'just-opened' }] });
  handoffDraft('offloaded', { text: 'unfinished', attachments: [] });
  useDraftContent.setState({
    byThread: { draft: [{ kind: 'capture', id: '1', note: 'keep', type: 'screenshot', imageDataUrl: '' }] },
  });
  await user.click(screen.getByRole('button', { name: 'Delete 5 items' }));
  expect(await screen.findByText(/Deleted 2 archived sessions and 3 completed tasks/)).toBeTruthy();
  expect(deletes().map((c) => c.body)).toEqual(
    ['archived', 'todos'].map((scope) => ({
      scope,
      days: 90,
      preview: scope,
      confirm: true,
      protectedIds: ['just-opened', 'offloaded', 'draft'],
    })),
  );
});

it('says when a cleanup stopped halfway, and counts again with nothing ticked', async () => {
  const { user, calls } = await openCleanup();
  await user.click(screen.getByRole('checkbox', { name: 'Archived sessions' }));
  vi.mocked(fetch).mockRejectedValueOnce(new Error('gone'));
  const counted = calls.length;
  await user.click(screen.getByRole('button', { name: 'Delete 2 items' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The cleanup stopped.');
  expect(await screen.findByRole('checkbox', { name: 'Archived sessions' })).not.toBeChecked();
  expect(calls.length).toBeGreaterThan(counted);
});

it('requires consent before a daily limit takes effect and skips the next run when switched to Forever', async () => {
  const { runDaily } = await import('../history-limits');
  const { user, calls } = await openCleanup();
  await user.click(screen.getByTestId('cleanup-daily'));
  const choose = async (days: number) => {
    await user.click(screen.getByTestId('cleanup-limit-archived'));
    await user.click(await screen.findByTestId('cleanup-limit-archived-' + days));
  };
  await choose(30);
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  await runDaily(9999, 'local');
  const deletes = () => calls.filter((c) => c.path.endsWith('/delete'));
  expect(deletes()).toHaveLength(0);
  await choose(30);
  await user.click(await screen.findByRole('button', { name: 'Delete 2 and turn on' }));
  await screen.findByText(/Deleted 2 on/);
  await runDaily(9999, 'local');
  expect(deletes()).toHaveLength(1);
  const time = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(time + 86400001);
  await runDaily(9999, 'local');
  expect(deletes()).toHaveLength(2);
  await choose(0);
  vi.spyOn(Date, 'now').mockReturnValue(time + 172800001);
  await runDaily(9999, 'local');
  expect(deletes()).toHaveLength(2);
});
