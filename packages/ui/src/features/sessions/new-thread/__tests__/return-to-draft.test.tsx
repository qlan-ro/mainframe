import {
  chatList,
  client,
  flush,
  switchTo,
  LOCAL,
  main,
  openDraft,
  openSession,
  REMOTE,
  visit,
  mount,
  toasts,
} from './draft-switch-fixture';
import { waitingDrafts } from '../draft-carry';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuiState } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useCloudAccount } from '@/features/cloud/account';
import { getProviderSettings } from '@/lib/api/settings';
import { saveRestartDrafts } from '@/features/chat/runtime/restart-drafts';
import { readAll } from '@/features/chat/outbox/disk';
import { patchDraftConfig, getDraftConfig, useDraftConfig } from '../../runtime/draft-config';
import { useOpenNewThreadDraft } from '../use-open-new-thread-draft';
import { DraftTask } from '../DraftTask';

vi.mock('@/lib/api/adapters', () => ({
  getEffectiveModel: async () => null,
  getAdapters: async () => [
    { id: 'claude', installed: true, capabilities: {}, models: [{ id: 'opus', label: 'Opus', isDefault: true }] },
  ],
}));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: vi.fn(async () => ({})) }));

function New() {
  const open = useOpenNewThreadDraft();
  const id = useAuiState((s) => s.threads.mainThreadId);
  const task = useDraftConfig(id)?.task;
  return (
    <TooltipProvider>
      <button onClick={() => void open({ projectId: 'p1' })}>New in P1</button>
      {task && <DraftTask threadId={id} task={task} editing={false} setEditing={() => {}} />}
    </TooltipProvider>
  );
}
afterEach(() => useCloudAccount.setState({ account: null }));

async function begin() {
  fireEvent.click(screen.getByText('New in P1'));
  await flush();
  await waitFor(() =>
    expect(
      getDraftConfig(main())?.projectId,
      toasts.error.mock.calls
        .flat()
        .map((a) => a.description ?? a)
        .join(),
    ).toBe('p1'),
  );
}

it('opens a local draft when the account arrives with the project settings', async () => {
  mount(<New />);
  await flush();
  vi.mocked(getProviderSettings).mockImplementationOnce(async () => {
    useCloudAccount.setState({ account: { profile: { id: 'me' } } as never });
    return {} as never;
  });
  await begin();
  expect(toasts.error).not.toHaveBeenCalled();
});

it('keeps the task tile after visiting another worker then choosing New in the same project', async () => {
  const id = await openDraft(<New />);
  act(() => patchDraftConfig(id, { taskKey: 'todo:1', task: { title: 'Water plants', prompt: 'Water the ferns' } }));
  expect(screen.getByText('Water plants')).toBeVisible();
  expect(screen.getByTestId('composer-task-tile')).toHaveTextContent('Add a note');
  const issue = { title: 'Water plants', prompt: 'Water the ferns', detail: 'GitHub issue #412', issue: true };
  act(() => patchDraftConfig(id, { task: issue }));
  expect(screen.getByTestId('composer-task-tile')).toHaveTextContent('GitHub issue #412');
  await openSession();
  await visit(REMOTE);
  await act(async () => void (await client.threads.switchToNewThread()));
  await act(async () => switchTo(LOCAL, { carry: 'always' }));
  await flush();
  await openSession();
  expect(waitingDrafts()).toHaveLength(1);
  await begin();
  expect(screen.getByText('Water plants')).toBeVisible();
});

it('saves text written before picking a project', async () => {
  mount();
  await flush();
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  await act(async () => client.composer.setText('choose later'));
  act(() => void saveRestartDrafts());
  expect(readAll()).toMatchObject([{ draft: { text: 'choose later' } }]);
});

it('keeps what was written before a project was picked, and in each chat, while others are open', async () => {
  chatList.mockResolvedValue(['chat-8', 'chat-9'].map((id) => ({ id, title: id, projectId: 'p1' }) as never));
  mount();
  await flush();
  const write = (text: string) => act(async () => client.composer.setText(text));
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  await write('no project yet');
  await openSession('chat-8');
  expect(client.composer.getState().text).toBe('');
  await write('in the first');
  await openSession('chat-9');
  expect(client.composer.getState().text).toBe('');
  await openSession('chat-8');
  expect(client.composer.getState().text).toBe('in the first');
  await act(async () => void (await client.threads.switchToNewThread()));
  await flush();
  expect(client.composer.getState().text).toBe('no project yet');
});
