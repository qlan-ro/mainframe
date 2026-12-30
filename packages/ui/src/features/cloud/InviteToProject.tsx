import { useCallback } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { InviteDialog } from '../cloud-team/InviteDialog';
import { useBotDirectory } from '../projects/bot-directory';
import { keepOwnNotes, ownNotes } from '../projects/knowledge-command';
import { keepOwnMemory } from '../projects/PrivateMemory';
import { useCloudAccount } from './account';
import { CloudSignIn } from './CloudAccess';
import { rememberProject } from './known';
import { shareInstructions } from './project-knowledge';
import { useCloudView } from './view';
import { bindLocalProject, refreshCloud } from './workspace';

interface Props {
  local: Pick<Project, 'id' | 'name'>;
  close: () => void;
}

/** The first invitation to a private project, with the sign-in before it. */
export function InviteToProject({ local, close }: Props) {
  const view = useCloudView();
  const { data: directory, error } = useBotDirectory(local.id);
  // Signing in closes that window too, and the invitation follows.
  const cancel = useCallback(() => {
    if (!useCloudAccount.getState().account) close();
  }, [close]);
  if (view.state === 'signed-out' || (view.state === 'saved' && view.reason === 'expired'))
    return <CloudSignIn close={cancel} />;
  if (!directory && !error) return null;
  const account = view.state === 'live' ? view.account : null;
  return (
    <InviteDialog
      close={close}
      api={account?.api ?? null}
      local={local}
      setup={
        account && directory
          ? {
              instructions: directory.projectInstructions.trim(),
              notes: ownNotes(local.id).length,
              share: (created, text) => shareInstructions({ account, project: created }, text),
            }
          : undefined
      }
      onCreated={() => void refreshCloud()}
      onPromoted={(created) => {
        if (!account) return;
        keepOwnNotes(local.id);
        keepOwnMemory(account.profile.id, local.id);
        bindLocalProject(account, created, local.id);
        rememberProject(created);
        void refreshCloud();
      }}
    />
  );
}
