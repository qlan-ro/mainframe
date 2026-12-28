import { FadeLabel } from '@/components/ui/fade-label';
import { Lock, Users } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

/** Who reads a bot's conversation. A coordinator has no checkout to pick, so its line also names the worker. */
export function AudiencePart({ bot }: { bot: ProjectBot }) {
  const worker = getActiveDaemon();
  const Icon = bot.shared ? Users : Lock;
  const audience = bot.shared ? 'Shared with the project' : 'Private to you';
  const place = worker.kind === 'local' ? 'This Mac' : worker.label;
  return (
    <span
      role="note"
      data-testid="composer-audience"
      className="flex min-w-0 items-center gap-1.5 px-1.5 text-meta text-muted-foreground"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <FadeLabel>{bot.coordinator ? `${audience} · ${place}` : audience}</FadeLabel>
    </span>
  );
}
