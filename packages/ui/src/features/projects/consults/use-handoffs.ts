import { useEffect, useRef, useState } from 'react';
import type { HandoffProposal } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectBots } from '@/lib/api/project-bots';
import { useChatController } from '../../sessions/runtime/use-chat-controller';
import { useControllerState } from '../../chat/runtime/use-chat-thread-runtime';
import { isRunningFromState } from '../../chat/runtime/chat-extras';
import type { HomeRef } from '../placement/consult-links';

/** Home's handoff proposals, reread whenever the coordinator's turn ends. */
export function useHandoffs(port: number, { workerId, projectId, chatId }: HomeRef) {
  const [rows, setRows] = useState<HandoffProposal[]>([]);
  const [busy, setBusy] = useState<string>();
  const [refresh, reload] = useState(0);
  const running = isRunningFromState(useControllerState(useChatController(chatId, port)));
  const deciding = useRef(false);
  useEffect(() => {
    if (running) return;
    let active = true;
    void projectBots.handoffs(port, projectId, chatId).then(
      (list) => {
        if (active && getActiveDaemon().id === workerId) setRows(list);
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
      const row = await projectBots.decideHandoff(port, projectId, id, decision, chatId);
      if (getActiveDaemon().id !== workerId) return;
      setRows((list) => list.map((r) => (r.id === row.id ? row : r)));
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
