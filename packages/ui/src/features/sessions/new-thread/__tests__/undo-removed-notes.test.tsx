/** Undo on a file's removed comments only gives them back to the message they were taken from. */
import {
  client,
  codeNote,
  flush,
  go,
  main,
  openDraft,
  openSession,
  REMOTE,
  SETUP,
  toasts,
  visit,
} from './draft-switch-fixture';
import { DraftFolderPicker } from '@/features/chat/composer/strips/DraftFolderPicker';
import { useProjectsStore } from '@/store/projects';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { ComposerAttachments } from '@/features/chat/composer/attachments/ComposerAttachmentStrip';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useSubmitComposition, type SubmitComposition } from '@/features/chat/composer/segments/use-submit-composition';
import { patchDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { moveDraft } from '../move-draft';
import { resetNewThreadDraft } from '../reset-new-thread-draft';

vi.mock('@/lib/daemon/acp-session-config', () => ({ applySetupConfig: vi.fn() }));

const WHOLE_SETUP = {
  ...{ ...SETUP, permissionMode: 'default' as const, planMode: false, effort: null },
  ...{ fast: false, ultracode: false, adaptiveThinking: false },
};
let submit: SubmitComposition;
function Box() {
  submit = useSubmitComposition();
  return (
    <TooltipProvider>
      <ComposerAttachments />
    </TooltipProvider>
  );
}
const notes = () =>
  Object.values(useDraftContent.getState().byThread)
    .flat()
    .map(({ note }) => note);

/** Removes both comments on the file, and answers with the Undo that was offered. */
async function removeNotes() {
  act(() => useDraftContent.getState().add(main(), [codeNote('first'), codeNote('second')]));
  await userEvent.click(screen.getByRole('button', { name: 'Remove 2 notes on a' }));
  expect(notes()).toEqual([]);
  const [, { action }] = toasts.info.mock.lastCall as [string, { action: { onClick: () => void } }];
  toasts.info.mockClear();
  return async () => {
    await act(async () => action.onClick());
    await flush();
  };
}

const toProject = async () =>
  act(() => moveDraft(main(), SETUP, { projectId: 'p2' }, () => patchDraftConfig(main(), { projectId: 'p2' })));

it.each<[string, () => Promise<unknown>]>([
  ['moved to another project', toProject],
  ['taken to another worker', () => go(REMOTE)],
  ['left for another worker', () => visit(REMOTE)],
  [
    'followed by a New in the same slot',
    async () => {
      act(() => resetNewThreadDraft(main()));
      await act(async () => void (await client.threads.switchToNewThread()));
    },
  ],
  [
    'sent',
    async () => {
      act(() => setDraftConfig(main(), WHOLE_SETUP));
      vi.mocked(createAcpSession).mockResolvedValue({ id: 'chat-1' } as Chat);
      await act(async () => submit());
    },
  ],
])('gives nothing back once the draft was %s', async (_what, change) => {
  await openDraft(<Box />);
  await act(async () => client.composer.setText('look at this'));
  const undo = await removeNotes();
  await change();
  await flush();
  toasts.info.mockClear();
  await undo();
  expect(notes()).toEqual([]);
  expect(toasts.info).toHaveBeenCalledExactlyOnceWith('Nothing to undo', {
    description: 'That draft was sent, closed or moved.',
  });
});

it('gives them back while the message is still being written, also behind another session', async () => {
  await openDraft(<Box />);
  await act(async () => client.composer.setText('look at this'));
  const undo = await removeNotes();
  const draft = main();
  await openSession();
  await undo();
  expect(useDraftContent.getState().byThread[draft]?.map(({ note }) => note)).toEqual(['first', 'second']);
  expect(toasts.info).not.toHaveBeenCalled();
});

const folders = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/projects', () => ({
  getProjectFolders: folders,
  getProjects: async () => useProjectsStore.getState().projects,
}));

it('rejects Undo when a folder disappears during a refresh', async () => {
  useProjectsStore.setState({
    projects: [{ id: 'p1', kind: 'named', path: '/current', name: 'Current' } as never],
    listed: true,
  });
  let finish!: () => void;
  folders.mockImplementation(
    () =>
      new Promise((done) => {
        finish = () => done(['/current']);
      }),
  );
  const draft = { ...SETUP, boundProjectPath: '/old' };
  function Picker() {
    return (
      <>
        <Box />
        <DraftFolderPicker localId={main()} draft={draft} projectId="p1" />
      </>
    );
  }
  await openDraft(<Picker />);
  act(() => setDraftConfig(main(), draft));
  const undo = await removeNotes();
  await act(async () => finish());
  await flush();
  await undo();
  expect(notes()).toEqual([]);
});
