import { expect, it } from 'vitest';
import { useActiveBasesStore } from '../active-bases-store';
import { isWorkspaceFilesPanelOpen, useWorkspaceFilesPanel } from '../workspace-files-panel';

it('records the Files panel open state under the active scope, independently per scope', () => {
  useWorkspaceFilesPanel.setState({ openByScope: {} });
  useActiveBasesStore.setState({ scopeKey: 'proj-1:worktree-a' });
  useWorkspaceFilesPanel.getState().setOpen(true);
  useActiveBasesStore.setState({ scopeKey: 'proj-2:worktree-b' });
  useWorkspaceFilesPanel.getState().setOpen(false);
  const { openByScope } = useWorkspaceFilesPanel.getState();
  expect(isWorkspaceFilesPanelOpen(openByScope, 'proj-1:worktree-a')).toBe(true);
  expect(isWorkspaceFilesPanelOpen(openByScope, 'proj-2:worktree-b')).toBe(false);
  useActiveBasesStore.setState({ scopeKey: null });
  useWorkspaceFilesPanel.getState().setOpen(true);
  expect(isWorkspaceFilesPanelOpen(useWorkspaceFilesPanel.getState().openByScope, null)).toBe(true);
  expect(isWorkspaceFilesPanelOpen(useWorkspaceFilesPanel.getState().openByScope, 'proj-3:worktree-c')).toBe(false);
});
