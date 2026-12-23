import { useEffect, useRef, useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import { useChatController } from '../../sessions/runtime/use-chat-controller';
import { useControllerState } from '../../chat/runtime/use-chat-thread-runtime';
import { isRunningFromState } from '../../chat/runtime/chat-extras';
import type { HomeRef } from '../placement/consult-links';
import { projectRules } from '../turn-context';
import { putDecision, putHandoffs, useHandoffRows } from './pending-handoffs';

/** Home's handoff proposals, reread whenever the coordinator's turn ends. */
export function useHandoffs(port: number, { workerId, projectId, chatId }: HomeRef) {
  const rows = useHandoffRows({ workerId, projectId, chatId });
  const [busy, setBusy] = useState<string>();
  const [refresh, reload] = useState(0);
  const running = isRunningFromState(useControllerState(useChatController(chatId, port)));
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
  async function decide(id: string, decision: 'approve' | 'decline') {
    if (deciding.current) return;
    deciding.current = true;
    setBusy(id);
    try {
      const rules = decision === 'approve' ? await projectRules({ workerId, projectId }) : undefined;
      const input = { homeChatId: chatId, projectRules: rules };
      const row = await projectBots.decideHandoff(port, projectId, id, decision, input);
      if (getActiveDaemon().id !== workerId) return;
      putDecision({ workerId, projectId, chatId }, row);
      return row;
    } catch (error) {
      reload((n) => n + 1);
      throw error;
    } finally {
      deciding.current = false;
      setBusy(undefined);
    }
  }
  return { rows, busy, decide };
}
