import { ArrowRightLeft, ArrowUp, UsersRound } from 'lucide-react';
import { useChatHeaderParentLink } from '../chat/thread/use-chat-header-parent-link';
import { useDirectBot } from '../projects/bot-directory';
import { SideChatToggle } from '../side-chat/SideChatToggle';
import { cloudConfigured } from '../cloud/account';
import { useShareAction } from '../branch-view/use-share-action';
import { ActionIcon } from './ActionIcon';
import { useHandOffAction, useOpenChatId } from './use-hand-off-action';

function OpenParent() {
  const link = useChatHeaderParentLink();
  if (!link) return null;
  return (
    <ActionIcon
      label="Open parent session"
      reason={link.onActivate ? undefined : link.text}
      hint={link.text}
      testId="session-action-parent"
      onClick={() => link.onActivate?.()}
    >
      <ArrowUp />
    </ActionIcon>
  );
}

function HandOff({ chatId }: { chatId: string }) {
  const action = useHandOffAction(chatId);
  if (!action) return null;
  return (
    <ActionIcon label="Hand off…" reason={action.reason} testId="session-action-hand-off" onClick={() => action.run()}>
      <ArrowRightLeft />
    </ActionIcon>
  );
}

function Share({ chatId }: { chatId: string }) {
  const { label, state, run } = useShareAction(chatId);
  if (state.kind === 'unavailable' && !state.shared && !cloudConfigured()) return null;
  return (
    <ActionIcon
      label={label}
      reason={state.kind === 'unavailable' ? state.reason : undefined}
      hint={state.kind === 'shared' ? state.note : undefined}
      lit={state.kind === 'shared' || (state.kind === 'unavailable' && state.shared)}
      testId="session-action-share"
      onClick={run}
    >
      <UsersRound />
    </ActionIcon>
  );
}

/** The header's one slot for what can be done with the open session (D78). */
export function SessionActions() {
  const chatId = useOpenChatId();
  // The conversation of Home or a project's page stays private and on its worker.
  const own = !!useDirectBot(chatId)?.coordinator;
  return (
    <>
      <OpenParent />
      {chatId && !own && <HandOff chatId={chatId} />}
      {chatId && !own && <Share chatId={chatId} />}
      <SideChatToggle />
    </>
  );
}
