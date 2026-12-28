import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import type { Scope } from './audience';
import { refreshSharedBots, useSharedBots } from './bots';

interface Props {
  localId: string;
  /** The bot as it was when the person asked. */
  bot: SharedBot;
  scope: Scope;
  anchor?: HTMLElement;
  removed: () => void;
  close: () => void;
}

export function RemoveSharedBot({ localId, bot, anchor, scope, removed, close }: Props) {
  const current = useSharedBots(localId).find(({ id }) => id === bot.id) ?? bot;
  async function remove() {
    const api = createCloudBotsApi(scope.account.transport, scope.project.id);
    try {
      await api.remove(bot.id, current.revision);
    } catch (error) {
      if (!(error instanceof CloudError) || error.code !== 'stale_revision') throw error;
      await refreshSharedBots(localId);
      throw new Error(`${bot.name} was changed just now. Remove it again if you still want to.`);
    }
  }
  return (
    <ConfirmDialog
      open
      destructive
      anchor={anchor}
      title="Remove shared bot?"
      name={bot.name}
      body="Nobody can send it messages any more. Everyone who could use it can still read its conversations."
      action={remove}
      confirmLabel="Remove bot"
      pendingLabel="Removing…"
      testid="shared-bot-remove"
      onConfirm={() => {
        removed();
        close();
      }}
      onCancel={close}
    />
  );
}
