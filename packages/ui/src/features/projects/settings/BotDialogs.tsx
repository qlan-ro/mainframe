import type { Project } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import type { useProjectKnowledge } from '../../cloud/project-knowledge';
import { openDirectConversation } from '../../shared-bots/api';
import type { Audience } from '../../shared-bots/audience';
import { EditSharedBotDialog } from '../../shared-bots/EditSharedBotDialog';
import { RemoveSharedBot } from '../../shared-bots/RemoveSharedBot';
import { SharedBotSettings } from '../../shared-bots/SharedBotSettings';
import type { Origin } from '../placement/placement-store';
import { removeBot } from './bot-actions';
import type { BotRow } from './bot-rows';
import { ConfirmDialog } from './ConfirmDialog';
import { EditBotDialog } from './EditBotDialog';
import { ReplaceCoordinatorDialog } from './ReplaceCoordinatorDialog';

export type Asked = { what: 'edit' | 'remove' | 'replace' | 'about'; row: BotRow };

interface RemoveProps {
  row: BotRow;
  origin: Origin;
  removed: () => void;
  close: () => void;
}

interface DialogsProps {
  asked?: Asked;
  project: Project;
  access: ReturnType<typeof useProjectKnowledge>;
  origin: Origin;
  audience?: Audience;
  close: () => void;
  changed: (row: BotRow) => void;
}

function RemoveBot({ row, origin, removed, close }: RemoveProps) {
  return (
    <ConfirmDialog
      title={`Remove ${row.name}?`}
      action="Remove"
      testId="bot-remove"
      confirm={async () => {
        await removeBot(row, origin);
        removed();
      }}
      close={close}
    >
      {row.everywhere ? `This removes it from all your projects on ${row.worker}. ` : ''}Your past chats with it stay
      readable.
    </ConfirmDialog>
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
      <SharedBotSettings
        bot={bot}
        model={`${row.providerName} · ${row.model}`}
        audience={audience}
        mine={access.project.membershipId}
        close={close}
        open={() => {
          close();
          openDirectConversation(project.id, row.id);
        }}
      />
    );
  if (what === 'remove')
    return <RemoveSharedBot localId={project.id} bot={bot} scope={scope} removed={() => changed(row)} close={close} />;
  return (
    <EditSharedBotDialog
      bot={bot}
      providerName={row.providerName}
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
  if (what === 'remove') return <RemoveBot row={row} origin={origin} removed={() => changed(row)} close={close} />;
  if (what === 'edit')
    return (
      <EditBotDialog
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
