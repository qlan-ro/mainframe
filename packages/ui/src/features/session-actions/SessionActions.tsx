import { FadeLabel } from '@/components/ui/fade-label';
import { ArrowRightLeft, UsersRound } from 'lucide-react';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { useDirectBot } from '../projects/bot-directory';
import { SideChatToggle } from '../side-chat/SideChatToggle';
import { useShareAction } from '../branch-view/use-share-action';
import { ActionIcon } from './ActionIcon';
import { useHandOffAction, useOpenChatId } from './use-hand-off-action';

function Share({ chatId, menu, specialist }: { chatId: string; menu: boolean; specialist: boolean }) {
  const { label, state, run, hasReaders } = useShareAction(chatId);
  const shared = state.kind === 'shared' || (state.kind === 'unavailable' && state.shared);
  const reason = state.kind === 'unavailable' ? state.reason : undefined;
  if (menu) {
    if (!shared && !hasReaders) return null;
    return (
      <ContextMenuItem data-testid="session-menu-share" disabledReason={reason} onSelect={run}>
        <UsersRound />
        {shared ? label : 'Share…'}
      </ContextMenuItem>
    );
  }
  if (!shared && !(specialist && hasReaders)) return null;
  return (
    <ActionIcon
      label={label}
      reason={reason}
      hint={state.kind === 'shared' ? state.note : undefined}
      lit={!!shared}
      testId="session-action-share"
      onClick={run}
    >
      <UsersRound className="@max-[26rem]/trailing:fill-current" />
      {shared && <FadeLabel className="max-w-[22cqi] @max-[26rem]/trailing:hidden">{label}</FadeLabel>}
    </ActionIcon>
  );
}

function HandOff({ chatId }: { chatId: string }) {
  const action = useHandOffAction(chatId);
  if (!action?.hasTarget) return null;
  return (
    <ContextMenuItem data-testid="session-action-hand-off" disabledReason={action.reason} onSelect={() => action.run()}>
      <ArrowRightLeft />
      Hand off…
    </ContextMenuItem>
  );
}

export function SessionActions({
  menu = false,
  narrow = false,
  collapse = false,
}: {
  menu?: boolean;
  narrow?: boolean;
  collapse?: boolean;
}) {
  const chatId = useOpenChatId();
  const bot = useDirectBot(chatId);
  const own = !!bot?.coordinator;
  return (
    <>
      {menu && chatId && !own && <HandOff chatId={chatId} />}
      {chatId && !own && <Share chatId={chatId} menu={menu} specialist={!!bot} />}
      {(!menu || narrow) && <SideChatToggle menuItem={menu ? ContextMenuItem : undefined} collapse={collapse} />}
    </>
  );
}
