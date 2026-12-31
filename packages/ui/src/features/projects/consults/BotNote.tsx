import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { BotMention } from '@/features/chat/composer/bot-mentions';
import { toChangesSummary, useWorkingChanges } from '@/features/review/use-working-changes';
import { isDraftSessionId } from '@/store/layout-persist';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { homeOf } from '../bot-listings';
import type { HomeRef } from '../placement/consult-links';

function ChangedFiles({ projectId, chatId }: HomeRef) {
  const port = useDaemonPort();
  const changes = useWorkingChanges({ port, projectId, chatId, draftFolder: undefined, withBranch: false });
  const { fileCount } = toChangesSummary(changes);
  if (changes.pending || changes.error || fileCount === 0) return null;
  return <> and can read its {fileCount === 1 ? 'changed file' : `${fileCount} changed files`}</>;
}

/** What a bot sees of the session that asks it, and what the session's agent sees of that. */
export function BotNote({ bot, home, isHome }: { bot: BotMention; home: HomeRef; isHome: boolean }) {
  if (bot.shared || bot.worker)
    return <>Only your question goes to the bot. This session’s agent sees neither it nor the answer.</>;
  return (
    <>
      <span className="text-foreground">
        {homeOf(bot.id, home.projectId) === MY_WORK ? (
          <>{bot.name} works in its own folder and learns which folder this session works in.</>
        ) : (
          <>
            {bot.name} works in this {isHome ? 'project' : 'session'}’s folder
            {!isDraftSessionId(home.chatId) && <ChangedFiles {...home} />}.
          </>
        )}
      </span>{' '}
      It asks before it changes anything. This session’s agent sees neither your question nor the answer.
    </>
  );
}
