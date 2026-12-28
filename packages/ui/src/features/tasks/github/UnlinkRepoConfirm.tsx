/**
 * UnlinkRepoConfirm — the "Unlink repo…" confirmation.
 *
 * Mounted only while it is open, so the count it states is always the pair
 * count at the moment the question was asked. The copy carries both facts the
 * spec requires: how many pairs stop syncing, and that nothing is deleted.
 */
import React from 'react';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { useGitHubSyncStore } from './use-github-sync-store';

interface Props {
  anchor?: HTMLElement;
  onDone: () => void;
}

export function UnlinkRepoConfirm({ anchor, onDone }: Props): React.ReactElement | null {
  const { link, pairs, unlinkRepo } = useGitHubSyncStore();
  if (link === null) return null;

  const count = Object.keys(pairs).length;

  return (
    <ConfirmDialog
      open
      testid="tasks-github-unlink-dialog"
      anchor={anchor}
      title="Unlink repository?"
      name={`${link.owner}/${link.repo}`}
      body={`${count} ${count === 1 ? 'pair stops' : 'pairs stop'} syncing. The tasks and the issues stay as they are.`}
      action={unlinkRepo}
      confirmLabel="Unlink repository"
      pendingLabel="Unlinking…"
      destructive
      onCancel={onDone}
      onConfirm={onDone}
    />
  );
}
