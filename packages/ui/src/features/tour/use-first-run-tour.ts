import { useCallback, useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import { useDelayedVisible } from '@/lib/use-delayed-visible';
import { useTutorialStore } from '@/store/tutorial';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import { useSessionItems } from '../chat/orchestration/use-session-items';
import { resolveTourPlan, type TourStep } from './steps';

export function useFirstRunTour(): boolean {
  return !useTutorialStore((s) => s.completed);
}

const minute = 60_000;
const seenKey = (target: string) => 'mf:tip:' + target;

function useLongRun() {
  const running = useAuiState((s) => (s.thread.isRunning ? s.threadListItem?.id : undefined));
  return useDelayedVisible(!!running, { delay: minute, minVisible: 0, resetKey: running ?? null });
}

function useTipTriggers() {
  const [start] = useState(Date.now);
  const long = useLongRun();
  const sessions = useSessionItems().filter((item) => item.status === 'regular' && item.remoteId);
  const crowded = sessions.length >= 10;
  const search = useDelayedVisible(crowded, { delay: 5000, minVisible: 0 });
  const edited = useAuiState((s) => {
    const messages = s.thread.messages;
    for (let i = messages.length - 1; i >= Math.max(0, messages.length - 4); i--) {
      const message = messages[i]!;
      if (message.role !== 'assistant' || message.createdAt.getTime() < start) continue;
      if (
        message.content.some(
          (part) =>
            part.type === 'tool-call' &&
            !part.isError &&
            !part.isPreliminary &&
            part.result !== undefined &&
            ['edit', 'write'].includes(toolKind(part.toolName)),
        )
      )
        return true;
    }
    return false;
  });
  return { workspace: edited, search: search && crowded, daemon: long };
}

export function useTip() {
  const { workspace, search, daemon } = useTipTriggers();
  const [tip, setTip] = useState<TourStep>();
  const [cooling, setCooling] = useState(false);
  useEffect(() => {
    if (!cooling) return;
    const timer = setTimeout(() => setCooling(false), minute);
    return () => clearTimeout(timer);
  }, [cooling]);
  useEffect(() => {
    if (tip || cooling) return;
    const useful = { workspace, search, daemon };
    const [next] = resolveTourPlan((target) => {
      if (!useful[target] || guardedLocalStorage.getItem(seenKey(target))) return false;
      const button = document.querySelector<HTMLElement>(`[data-tut="${target}"]`);
      return !!button?.getBoundingClientRect().width && button.getAttribute('aria-pressed') !== 'true';
    });
    if (!next) return;
    const frame = requestAnimationFrame(() => setTip(next));
    return () => cancelAnimationFrame(frame);
  }, [workspace, search, daemon, tip, cooling]);
  useEffect(() => {
    if (tip) guardedLocalStorage.setItem(seenKey(tip.target), '1');
  }, [tip]);
  const dismiss = useCallback(() => {
    setTip(undefined);
    setCooling(true);
  }, []);
  return { tip, dismiss };
}
