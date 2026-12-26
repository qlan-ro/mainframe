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
      <ContextMenuItem data-testid="session-menu-share" disabled={!!reason} onSelect={run}>
        <UsersRound />
        <span>
          {shared ? label : 'Share…'}
          {reason && <span className="block text-xs">{reason}</span>}
        </span>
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
      {shared && <span className="max-w-[22cqi] truncate @max-[26rem]/trailing:hidden">{label}</span>}
    </ActionIcon>
  );
}

function HandOff({ chatId }: { chatId: string }) {
  const action = useHandOffAction(chatId);
  if (!action?.hasTarget) return null;
  return (
    <ContextMenuItem data-testid="session-action-hand-off" disabled={!!action.reason} onSelect={() => action.run()}>
      <ArrowRightLeft />
      <span>Hand off…{action.reason && <span className="block text-xs">{action.reason}</span>}</span>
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
