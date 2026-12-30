import { useEffect, useRef, useState } from 'react';
import { isOpenHandoff } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import type { HandoffProposal } from '@qlan-ro/mainframe-types';
import { isRunningFromState, useChatExtrasSelector } from '../../chat/runtime/chat-extras';
import type { HomeRef } from '../placement/consult-links';
import { approveRemoteHandoff, declineRemoteHandoff, isRemoteProposal } from '../placement/remote-handoff';
import { questionContext } from '../turn-context';
import { putDecision, putHandoffs, useHandoffRows } from './pending-handoffs';
import { useReread } from './use-reread';

type Decision = 'approve' | 'decline';

/** Home's handoff proposals, reread whenever the coordinator's turn ends or another device may have decided one. */
export function useHandoffs(port: number, { workerId, projectId, chatId }: HomeRef) {
  const rows = useHandoffRows({ workerId, projectId, chatId });
  const [busy, setBusy] = useState<string>();
  const [refresh, reread] = useReread((chat) => !busy && chat.id === chatId && rows.some(isOpenHandoff));
  const running = useChatExtrasSelector((extras) => extras !== undefined && isRunningFromState(extras.state));
  const deciding = useRef(false);
  useEffect(() => {
    if (running) return;
    let active = true;
    void projectBots.handoffs(port, projectId, chatId).then(
      (list) => {
        if (active && getActiveDaemon().id === workerId) putHandoffs({ workerId, projectId, chatId }, list);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [port, workerId, projectId, chatId, running, refresh]);
  async function send(row: HandoffProposal, decision: Decision, messageId?: string) {
    const home = { workerId, projectId, chatId };
    if (isRemoteProposal(row))
      return decision === 'approve' ? approveRemoteHandoff(home, row, messageId) : declineRemoteHandoff(home, row);
    const context = decision === 'approve' ? await questionContext({ workerId, projectId }) : {};
    const input = { homeChatId: chatId, messageId, ...context };
    return projectBots.decideHandoff(port, projectId, row.id, decision, input);
  }
  async function decide(asked: HandoffProposal, decision: Decision, messageId?: string) {
    if (deciding.current) return;
    deciding.current = true;
    setBusy(asked.id);
    try {
      const row = await send(asked, decision, messageId);
      if (getActiveDaemon().id !== workerId) return;
      putDecision({ workerId, projectId, chatId }, row);
      return row;
    } catch (error) {
      reread();
      throw error;
    } finally {
      deciding.current = false;
      setBusy(undefined);
    }
  }
  return { rows, busy, decide };
}
