import { useEffect, useRef, useState } from 'react';
import type { AssistantHandoff, HandoffMode } from '@qlan-ro/mainframe-types';
import { assistantHandoffs } from '@/lib/api/assistant-handoffs';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { ConsultRefused } from '@/features/chat/composer/bot-mentions';
import { hasLocalBinding, projectAccess } from '../../cloud/workspace';
import { projectRules } from '../../projects/turn-context';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';

/** Why a project linked to Mainframe Cloud can't receive text right now. */
function cloudRefusal(projectId: string) {
  if (!hasLocalBinding(projectId)) return null;
  const access = projectAccess(projectId);
  if (access === undefined) return 'Wait for Mainframe Cloud to check project access, then try again.';
  return access ? null : 'You no longer have access to this project. Nothing was sent.';
}

/** My Work's handoffs to project coordinators on the active worker. */
export function useHandoffs(conversation: string) {
  const port = useDaemonPort();
  const worker = getActiveDaemon();
  const [rows, setRows] = useState<AssistantHandoff[]>([]);
  const [failed, setFailed] = useState(false);
  const [refresh, reload] = useState(0);
  const pending = useRef<{ id: string; key: string } | null>(null);
  useEffect(() => {
    let active = true;
    void assistantHandoffs.list(port, conversation).then(
      (list) => {
        if (!active || worker !== getActiveDaemon()) return;
        setRows(list);
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [port, conversation, worker, refresh]);

  async function send(projectId: string, mode: HandoffMode, text: string) {
    if (worker !== getActiveDaemon()) throw new ConsultRefused('The worker changed. Reopen My Work. Nothing was sent.');
    const refusal = cloudRefusal(projectId);
    if (refusal) throw new ConsultRefused(refusal);
    const rules = await projectRules({ workerId: worker.id, projectId });
    const key = JSON.stringify([projectId, mode, text]);
    const requestId = pending.current?.key === key ? pending.current.id : crypto.randomUUID();
    pending.current = { id: requestId, key };
    const { chatId } = await assistantHandoffs.send(port, {
      requestId,
      homeChatId: conversation,
      projectId,
      mode,
      text,
      projectRules: rules,
    });
    pending.current = null;
    if (worker !== getActiveDaemon()) return null;
    reload((n) => n + 1);
    return chatId;
  }

  return { rows, failed, retry: () => reload((n) => n + 1), send };
}
