import { useAuiState } from '@assistant-ui/react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { workerInSentence } from '@/lib/daemon/local-target';
import { cloudConfigured } from '../cloud/account';
import { findSession, useSessionItems } from '../chat/orchestration/use-session-items';
import { useDirectBot } from '../projects/bot-directory';
import { openHandOff, type Suggestion } from '../session-moves/hand-off-request';
import { isUnderWay, useMove } from '../session-moves/moves';
import { movedToMember } from '../session-moves/person-transfer';
import { useMoveStatus } from '../session-moves/status';
import { useChatOffer } from '../session-moves/use-chat-offer';
import { useHandOffTargets } from '../session-moves/use-hand-off-targets';
import { useKnownLabel } from '../session-moves/worker-identity';
import { handOffBlock } from './hand-off-block';

export interface HandOffAction {
  /** Set while the chat can't be handed off. */
  reason?: string;
  hasTarget: boolean;
  run: (suggestion?: Suggestion) => void;
}

function useHandedTo(chatId: string, sent: ReturnType<typeof useChatOffer>): string | undefined {
  const link = useMoveStatus(chatId);
  const label = useKnownLabel(link?.workerId ?? '');
  if (sent?.offer.status === 'completed') return sent.to;
  if (!link) return undefined;
  return movedToMember(link) ? 'someone in the project' : (label ?? 'another worker');
}

/** The hand-off of a listed chat; null for a draft or an archived one, which have no title bar actions. */
export function useHandOffAction(chatId: string): HandOffAction | null {
  const item = findSession(useSessionItems(), chatId);
  const custom = item?.custom;
  const localId = custom?.projectId ?? '';
  const connected = useIsConnected();
  const bot = !!useDirectBot(chatId);
  const sent = useChatOffer(chatId, localId || undefined);
  const handedTo = useHandedTo(chatId, sent);
  const move = useMove(chatId);
  const { workers, people, settled } = useHandOffTargets(localId);
  if (!custom || item.status !== 'regular') return null;
  const reason = handOffBlock({
    connected,
    handedTo,
    movingTo: move && isUnderWay(move) ? workerInSentence(move.to) : undefined,
    bot,
    temporary: custom.temporary,
    projectless: custom.noProject || !localId,
    automation: !!custom.hiddenAutomationChat,
    takingOver: sent?.offer.status === 'accepted' ? sent.to : undefined,
    waiting: custom.hasPending,
    running: custom.isRunning === true || custom.displayStatus === 'working',
    hasTarget: workers.length + people.length > 0 || !settled,
    canInvite: cloudConfigured(),
  });
  return {
    reason,
    hasTarget:
      !bot &&
      !custom.temporary &&
      !custom.noProject &&
      !!localId &&
      !custom.hiddenAutomationChat &&
      workers.length + people.length > 0,
    run: (suggestion) => {
      if (!reason) openHandOff({ chatId, localId, title: item.title, adapterId: custom.adapterId, suggestion });
    },
  };
}

/** The daemon's id of the chat in the main column. */
export const useOpenChatId = () => useAuiState((s) => s.threadListItem?.remoteId);
