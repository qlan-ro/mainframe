import { FadeLabel } from '@/components/ui/fade-label';
import type { Audience } from './use-bot-audience';

export function AudiencePart({ audience: { Icon, text } }: { audience: Audience }) {
  return (
    <span
      role="note"
      data-testid="composer-audience"
      className="flex min-w-0 items-center gap-1.5 px-1.5 text-meta text-muted-foreground"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <FadeLabel>{text}</FadeLabel>
    </span>
  );
}
