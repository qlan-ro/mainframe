import { useEffect } from 'react';
import { mfToast } from '@/lib/toast';
import { closeSharedBot, useOpenBot, type OpenBot } from './api';
import { useSharedBotList } from './bots';
import { SharedBotDialog } from './SharedBotDialog';

function Opened({ open }: { open: OpenBot }) {
  const { scope, list } = useSharedBotList(open.localId);
  const bot = list?.bots.find((b) => b.id === open.botId);
  const gone = !scope || (list !== undefined && list.status !== 'loading' && !bot);
  useEffect(() => {
    if (!gone) return;
    closeSharedBot();
    mfToast.warning('You no longer have access to this shared bot.');
  }, [gone]);
  if (!scope || !bot) return null;
  return (
    <SharedBotDialog
      key={`${scope.project.membershipId}:${bot.id}:${open.sessionId ?? 'direct'}`}
      scope={scope}
      bot={bot}
      sessionId={open.sessionId}
      onClose={closeSharedBot}
    />
  );
}

export function SharedBotHost() {
  const open = useOpenBot((s) => s.open);
  return open ? <Opened open={open} /> : null;
}
