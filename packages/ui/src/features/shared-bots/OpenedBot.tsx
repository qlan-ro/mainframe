import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import { WithProjectSettings } from '../projects/settings/WithProjectSettings';
import { useProjects } from '../sessions/use-projects';
import { useEffect } from 'react';
import { mfToast } from '@/lib/toast';
import { GuestHeader } from '../chat/thread/GuestHeader';
import { closeSharedBot, openDirectConversation, type OpenBot } from './api';
import { useSharedBotList } from './bots';
import { SharedBotView } from './SharedBotView';

/** The shared bot conversation on screen, closed when the reader loses access to the bot. */
export function OpenedBot({ open }: { open: OpenBot }) {
  const project = useProjects().projects.find((p) => p.id === open.localId);
  const { scope, list } = useSharedBotList(open.localId);
  const bot = [...(list?.bots ?? []), ...(list?.removed ?? [])].find((b) => b.id === open.botId);
  const gone = !scope || (list !== undefined && list.status !== 'loading' && !bot);
  useEffect(() => {
    if (!gone) return;
    closeSharedBot();
    mfToast.warning('You no longer have access to this shared bot.');
  }, [gone]);
  if (!scope || !bot)
    return <GuestHeader kind="bot" projectId={open.localId} name="Shared bot" face={faceFromId(open.botId)} />;
  const view = (
    <SharedBotView
      key={`${scope.project.membershipId}:${bot.id}:${open.sessionId ?? 'direct'}`}
      scope={scope}
      localId={open.localId}
      bot={bot}
      sessionId={open.sessionId}
      onAsk={() => openDirectConversation(open.localId, bot.id)}
    />
  );
  return project ? <WithProjectSettings project={project}>{view}</WithProjectSettings> : view;
}
