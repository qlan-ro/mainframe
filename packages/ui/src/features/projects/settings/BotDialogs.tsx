import { workerInSentence } from '@/lib/daemon/local-target';
import type { Project } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import type { ProjectAccess } from '../../cloud/project-knowledge';

import type { Audience } from '../../shared-bots/audience';
import { SharedBotPage } from '../../shared-bots/SharedBotPage';
import { RemoveSharedBot } from '../../shared-bots/RemoveSharedBot';
import { SharedBotSettings } from '../../shared-bots/SharedBotSettings';
import type { Origin } from '../placement/placement-store';
import { removeBot } from './bot-actions';
import type { BotRow } from './bot-rows';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { PrivateBotPage } from './PrivateBotPage';
import { ReplaceCoordinatorDialog } from './ReplaceCoordinatorDialog';

export type Asked = { what: 'edit' | 'remove' | 'replace' | 'about'; row: BotRow; anchor?: HTMLElement };

interface RemoveProps {
  anchor?: HTMLElement;
  row: BotRow;
  origin: Origin;
  removed: () => void;
  close: () => void;
}

interface DialogsProps {
  asked?: Asked;
  project: Project;
  access: ProjectAccess | null;
  origin: Origin;
  audience?: Audience;
  close: () => void;
  changed: (row: BotRow) => void;
}

function RemoveBot({ row, anchor, origin, removed, close }: RemoveProps) {
  const everywhere = row.everywhere
    ? `This removes it from all your projects on ${workerInSentence(row.worker)}. `
    : '';
  return (
    <ConfirmDialog
      open
      destructive
      anchor={anchor}
      title="Remove bot?"
      name={row.name}
      body={`${everywhere}Your past chats with it stay readable.`}
      action={() => removeBot(row, origin)}
      confirmLabel="Remove bot"
      pendingLabel="Removing…"
      testid="bot-remove"
      onConfirm={() => {
        removed();
        close();
      }}
      onCancel={close}
    />
  );
}

/** Members read a shared bot's settings; the project owner changes and removes it. */
function SharedBotDialogs({ asked, project, access, audience, close, changed }: DialogsProps & { asked: Asked }) {
  const { what, row } = asked;
  const bot = row.shared;
  if (!bot || !audience || !access) return null;
  const scope = { account: access.account, project: access.project };
  if (what === 'about')
    return (
      <SharedBotSettings bot={bot} runsWith={row.runsWith} audience={audience} mine={access.project.membershipId} />
    );
  if (what === 'remove')
    return (
      <RemoveSharedBot
        localId={project.id}
        bot={bot}
        anchor={asked.anchor}
        scope={scope}
        removed={() => changed(row)}
        close={close}
      />
    );
  return (
    <SharedBotPage
      bot={bot}
      scope={scope}
      audience={audience}
      close={close}
      saved={() => {
        changed(row);
        close();
        mfToast.success(`Saved ${row.name}`);
      }}
    />
  );
}

export function BotDialogs(props: DialogsProps) {
  const { asked, project, access, origin, close, changed } = props;
  if (!asked) return null;
  const { what, row } = asked;
  if (row.shared) return <SharedBotDialogs {...props} asked={asked} />;
  if (what === 'replace' && row.bot)
    return <ReplaceCoordinatorDialog coordinator={row.bot} origin={origin} access={access} close={close} />;
  if (what === 'remove')
    return <RemoveBot row={row} anchor={asked.anchor} origin={origin} removed={() => changed(row)} close={close} />;
  if (what === 'edit')
    return (
      <PrivateBotPage
        row={row}
        origin={origin}
        projectName={project.name}
        close={close}
        saved={() => {
          changed(row);
          close();
          mfToast.success(`Saved ${row.name}`);
        }}
      />
    );
  return null;
}
