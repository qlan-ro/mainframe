import { Bot } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { originKey, usePlacement, type RemoteBot } from './placement-store';
import { useActiveWorkerId, workerLabel } from './worker-client';

const NONE: RemoteBot[] = [];

/** Private specialists created on another worker: a click opens them there. */
export function RemoteBotRows({
  projectId,
  className,
  open,
}: {
  projectId: string;
  className: string;
  open: (bot: RemoteBot) => void;
}) {
  const workerId = useActiveWorkerId();
  const bots = usePlacement((p) => p.remoteBots[originKey({ workerId, projectId })] ?? NONE);
  return bots.map((bot) => (
    <Button
      variant="ghost"
      size="sm"
      key={`${bot.workerId}:${bot.botId}`}
      data-testid={`project-remote-bot-${projectId}-${bot.botId}`}
      className={className}
      onClick={() => open(bot)}
    >
      <Bot className="size-3.5" />
      <FadeLabel className="flex-1 text-left">{bot.name}</FadeLabel>
      <span className="shrink-0 text-meta text-ink-secondary">{workerLabel(bot.workerId)}</span>
    </Button>
  ));
}
