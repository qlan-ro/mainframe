import { Bot, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { useOverlaysStore } from '@/store/overlays';
import type { ConversationTitle } from './use-conversation-title';

const WIDE_ONLY = '@max-[26rem]/trailing:hidden';

/** Names the open conversation, and opens search to switch to another. */
export function ConversationTitleButton({
  title,
  nameElsewhere = false,
}: {
  title: ConversationTitle;
  /** The name follows as a control of its own. */
  nameElsewhere?: boolean;
}) {
  const open = useOverlaysStore((s) => s.paletteOpen);
  const setOpen = useOverlaysStore((s) => s.setPaletteOpen);
  const { kind, name, projectName } = title;
  if (nameElsewhere && !projectName) return null;
  return (
    <Button
      variant="ghost"
      data-testid="chat-header-title"
      aria-label={`Switch session, now in ${projectName ? `${projectName} / ` : ''}${name}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => setOpen(true)}
      className="max-w-full min-w-0 shrink justify-start gap-1.5 px-2 text-body font-medium hover:bg-sidebar-accent"
    >
      {projectName && (
        <>
          <FadeLabel
            className={cn('max-w-[25cqi] shrink-0 font-normal text-muted-foreground', !nameElsewhere && WIDE_ONLY)}
          >
            {projectName}
          </FadeLabel>
          <span aria-hidden className={cn('font-normal text-muted-foreground', !nameElsewhere && WIDE_ONLY)}>
            /
          </span>
        </>
      )}
      {!nameElsewhere && kind === 'bot' && <Bot aria-hidden className="text-muted-foreground" />}
      {!nameElsewhere && (
        <>
          <FadeLabel>{name}</FadeLabel>
          <ChevronDown aria-hidden className="text-muted-foreground" />
        </>
      )}
    </Button>
  );
}
