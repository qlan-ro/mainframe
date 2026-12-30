/** The new worktree a draft's first send makes, and what the worktree gets of what its form showed. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { enableWorktree } from '../../../../lib/api/git';
import { createAcpSession } from '../../../../lib/daemon/acp-sessions';
import { useProjectsStore } from '../../../../store/projects';
import { resetNewThreadDraft } from '../../new-thread/reset-new-thread-draft';
import { setDraftConfig, type DraftCfg } from '../draft-config';
import { createForLocal } from '../new-thread-coordinator';

vi.mock('../../../../lib/api/chats');
vi.mock('../../../../lib/daemon/acp-sessions');
vi.mock('../../../../lib/daemon/acp-session-config');
vi.mock('../../../../lib/api/git');

const ID = '__LOCALID_a';
const PORT = 31415;
const DRAFT: DraftCfg = {
  projectId: 'p1',
  adapterId: 'claude',
  model: 'snapshot-model',
  permissionMode: 'default',
  planMode: false,
  effort: null,
  fast: false,
  ultracode: false,
  adaptiveThinking: false,
  pendingWorktree: { baseBranch: 'main', branchName: 'feat/new' },
};
const SHOWN = { projectId: 'p1', files: ['.env'], copy: true, commands: ['pnpm install'], run: false };
const SENT = { copyFiles: ['.env'], commands: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createAcpSession).mockResolvedValue({ id: 'chat-1' } as Chat);
  useProjectsStore.setState({ projects: [{ id: 'p1', name: 'Shop', path: '/srv/shop' } as Project] });
});
afterEach(() => {
  resetNewThreadDraft(ID);
  useProjectsStore.setState({ projects: [] });
});

it.each<[string, Partial<DraftCfg>, object | undefined]>([
  ['nothing else when its form was never open', {}, undefined],
  ['what its form showed, less what was left unticked', { worktreeContents: SHOWN }, SENT],
  [
    'what its form showed before a second folder was added to the project’s own',
    { worktreeContents: SHOWN, boundProjectPath: '/srv/shop', inputFolders: ['/srv/stock'] },
    SENT,
  ],
  ['nothing the form showed for another folder', { worktreeContents: { ...SHOWN, folder: '/srv/other' } }, undefined],
])('is made once the chat exists, with %s', async (_what, draft, contents) => {
  setDraftConfig(ID, { ...DRAFT, ...draft });
  await expect(createForLocal(ID, PORT)).resolves.toEqual({ remoteId: 'chat-1' });
  expect(vi.mocked(enableWorktree).mock.calls).toEqual([[PORT, 'chat-1', 'main', 'feat/new', contents]]);
});
