import { describe } from 'vitest';
import * as git from '../git';
import { GET, PORT, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const ID = 'proj-abc';
const G = `/api/projects/${ID}/git`;
const post = (body: object) => send('POST', body);
const TREE = { files: [{ path: 'a.ts', status: 'M' }], treeState: 'tree-1', activeOperation: 'rebase' };
const WORKTREES = [{ path: '/repo/.git/worktrees/feat', branch: 'feat/my-feature' }];

describe('git routes', () => {
  itSendsRoutes([
    { name: 'getGitBranch', call: () => git.getGitBranch(PORT, ID), url: `${G}/branch`, init: GET },
    {
      name: 'getGitBranch encodes the project id and scopes to a chat',
      call: () => git.getGitBranch(PORT, 'my project/1', 'chat-1'),
      url: '/api/projects/my%20project%2F1/git/branch?chatId=chat-1',
      init: GET,
    },
    { name: 'getGitBranches', call: () => git.getGitBranches(PORT, ID), url: `${G}/branches`, init: GET },
    {
      name: 'getGitBranches in a chat',
      call: () => git.getGitBranches(PORT, ID, 'chat-2'),
      url: `${G}/branches?chatId=chat-2`,
      init: GET,
    },
    {
      name: 'gitCheckout',
      call: () => git.gitCheckout(PORT, ID, 'feat/xyz'),
      url: `${G}/checkout`,
      init: post({ branch: 'feat/xyz' }),
    },
    {
      name: 'gitCheckout in a chat',
      call: () => git.gitCheckout(PORT, ID, 'main', 'chat-3'),
      url: `${G}/checkout`,
      init: post({ branch: 'main', chatId: 'chat-3' }),
    },
    {
      name: 'gitCreateBranch',
      call: () => git.gitCreateBranch(PORT, ID, 'feat/new'),
      url: `${G}/branch`,
      init: post({ name: 'feat/new' }),
    },
    {
      name: 'gitCreateBranch from a start point in a chat',
      call: () => git.gitCreateBranch(PORT, ID, 'feat/new', 'main', 'chat-4'),
      url: `${G}/branch`,
      init: post({ name: 'feat/new', startPoint: 'main', chatId: 'chat-4' }),
    },
    { name: 'gitFetch', call: () => git.gitFetch(PORT, ID), url: `${G}/fetch`, init: post({}) },
    {
      name: 'gitFetch a remote in a chat',
      call: () => git.gitFetch(PORT, ID, 'upstream', 'chat-5'),
      url: `${G}/fetch`,
      init: post({ remote: 'upstream', chatId: 'chat-5' }),
    },
    { name: 'gitPull', call: () => git.gitPull(PORT, ID), url: `${G}/pull`, init: post({}) },
    {
      name: 'gitPull passes its options through',
      call: () => git.gitPull(PORT, ID, { remote: 'origin', branch: 'main', localBranch: 'main', chatId: 'chat-6' }),
      url: `${G}/pull`,
      init: post({ remote: 'origin', branch: 'main', localBranch: 'main', chatId: 'chat-6' }),
    },
    {
      name: 'gitPush passes its options through',
      call: () => git.gitPush(PORT, ID, { branch: 'main', remote: 'origin', chatId: 'chat-7' }),
      url: `${G}/push`,
      init: post({ branch: 'main', remote: 'origin', chatId: 'chat-7' }),
    },
    {
      name: 'getGitWorkingTree keeps the state and the operation beside the files',
      call: () => git.getGitWorkingTree(PORT, ID, 'chat-1'),
      url: `${G}/status?chatId=chat-1`,
      init: GET,
      data: TREE,
      result: TREE,
    },
    {
      name: 'getGitStatus extracts the files',
      call: () => git.getGitStatus(PORT, ID),
      url: `${G}/status`,
      init: GET,
      data: TREE,
      result: TREE.files,
    },
    {
      name: 'gitCommit names the tree it was asked to commit',
      call: () => git.gitCommit(PORT, ID, 'fix: x', 'tree-1', 'chat-1'),
      url: `${G}/commit?chatId=chat-1`,
      init: post({ message: 'fix: x', treeState: 'tree-1' }),
    },
    {
      name: 'gitContinueRebase in a selected folder',
      call: () => git.gitContinueRebase(PORT, ID, 'tree-1', { folder: '/wt/x' }),
      url: `${G}/continue-rebase?folder=%2Fwt%2Fx`,
      init: post({ treeState: 'tree-1' }),
    },
    {
      name: 'gitMerge',
      call: () => git.gitMerge(PORT, ID, 'feat/x'),
      url: `${G}/merge`,
      init: post({ branch: 'feat/x' }),
    },
    {
      name: 'gitPreviewMerge in a chat',
      call: () => git.gitPreviewMerge(PORT, ID, 'main', 'chat-8'),
      url: `${G}/preview-merge`,
      init: post({ branch: 'main', chatId: 'chat-8' }),
    },
    {
      name: 'gitMerge in a chat',
      call: () => git.gitMerge(PORT, ID, 'main', 'chat-8'),
      url: `${G}/merge`,
      init: post({ branch: 'main', chatId: 'chat-8' }),
    },
    {
      name: 'gitRebase',
      call: () => git.gitRebase(PORT, ID, 'main'),
      url: `${G}/rebase`,
      init: post({ branch: 'main' }),
    },
    { name: 'gitAbort', call: () => git.gitAbort(PORT, ID), url: `${G}/abort`, init: post({}) },
    {
      name: 'gitAbort in a chat',
      call: () => git.gitAbort(PORT, ID, 'chat-9'),
      url: `${G}/abort`,
      init: post({ chatId: 'chat-9' }),
    },
    {
      name: 'gitRenameBranch',
      call: () => git.gitRenameBranch(PORT, ID, 'old', 'new'),
      url: `${G}/rename-branch`,
      init: post({ oldName: 'old', newName: 'new' }),
    },
    {
      name: 'gitRenameBranch in a chat',
      call: () => git.gitRenameBranch(PORT, ID, 'old', 'new', 'chat-10'),
      url: `${G}/rename-branch`,
      init: post({ oldName: 'old', newName: 'new', chatId: 'chat-10' }),
    },
    {
      name: 'gitDeleteBranch',
      call: () => git.gitDeleteBranch(PORT, ID, 'feat/done'),
      url: `${G}/delete-branch`,
      init: post({ name: 'feat/done' }),
    },
    {
      name: 'gitDeleteBranch forced on the remote in a chat',
      call: () => git.gitDeleteBranch(PORT, ID, 'feat/done', { force: true, remote: true, chatId: 'chat-11' }),
      url: `${G}/delete-branch`,
      init: post({ name: 'feat/done', force: true, remote: true, chatId: 'chat-11' }),
    },
    { name: 'gitUpdateAll', call: () => git.gitUpdateAll(PORT, ID), url: `${G}/update-all`, init: post({}) },
    {
      name: 'gitUpdateAll in a chat',
      call: () => git.gitUpdateAll(PORT, ID, 'chat-12'),
      url: `${G}/update-all`,
      init: post({ chatId: 'chat-12' }),
    },
    {
      name: 'getProjectWorktrees extracts the worktrees',
      call: () => git.getProjectWorktrees(PORT, ID),
      url: `${G}/worktrees`,
      init: GET,
      data: { worktrees: WORKTREES },
      result: WORKTREES,
    },
    {
      name: 'deleteWorktree',
      call: () => git.deleteWorktree(PORT, ID, '/wt/feat'),
      url: `${G}/delete-worktree`,
      init: post({ worktreePath: '/wt/feat' }),
    },
    {
      name: 'deleteWorktree with its branch',
      call: () => git.deleteWorktree(PORT, ID, '/wt/feat', 'feat/my-feature'),
      url: `${G}/delete-worktree`,
      init: post({ worktreePath: '/wt/feat', branchName: 'feat/my-feature' }),
    },
    {
      name: 'enableWorktree encodes the chat id',
      call: () => git.enableWorktree(PORT, 'chat/has spaces', 'main', 'feat/x'),
      url: '/api/chats/chat%2Fhas%20spaces/enable-worktree',
      init: post({ baseBranch: 'main', branchName: 'feat/x' }),
    },
    {
      name: 'getGitBranch scopes to a selected folder',
      call: () => git.getGitBranch(PORT, ID, { folder: '/src/layout-print' }),
      url: `${G}/branch?folder=%2Fsrc%2Flayout-print`,
      init: GET,
    },
    {
      name: 'getGitBranches scopes to a selected folder',
      call: () => git.getGitBranches(PORT, ID, { folder: '/src/layout-print' }),
      url: `${G}/branches?folder=%2Fsrc%2Flayout-print`,
      init: GET,
    },
    {
      name: 'getGitCheckoutStatus scopes to a selected folder and worktree',
      call: () =>
        git.getGitCheckoutStatus(PORT, ID, { folder: '/src/layout-print', worktreePath: '/src/layout-print/wt' }),
      url: `${G}/checkout?folder=%2Fsrc%2Flayout-print&worktreePath=%2Fsrc%2Flayout-print%2Fwt`,
      init: GET,
    },
    {
      name: 'gitCheckout in a selected folder',
      call: () => git.gitCheckout(PORT, ID, 'layout-print', { folder: '/src/layout-print' }),
      url: `${G}/checkout`,
      init: post({ branch: 'layout-print', folder: '/src/layout-print' }),
    },
    {
      name: 'getProjectWorktrees scopes to a selected folder',
      call: () => git.getProjectWorktrees(PORT, ID, { folder: '/src/layout-print' }),
      url: `${G}/worktrees?folder=%2Fsrc%2Flayout-print`,
      init: GET,
      data: { worktrees: WORKTREES },
      result: WORKTREES,
    },
    {
      name: 'deleteWorktree in a selected folder',
      call: () =>
        git.deleteWorktree(PORT, ID, '/wt/feat', 'feat/my-feature', undefined, { folder: '/src/layout-print' }),
      url: `${G}/delete-worktree`,
      init: post({ worktreePath: '/wt/feat', branchName: 'feat/my-feature', folder: '/src/layout-print' }),
    },
    {
      name: 'attachWorktree encodes the chat id',
      call: () => git.attachWorktree(PORT, 'chat/has spaces', '/wt/x', 'feat/x'),
      url: '/api/chats/chat%2Fhas%20spaces/attach-worktree',
      init: post({ worktreePath: '/wt/x', branchName: 'feat/x' }),
    },
  ]);
});
