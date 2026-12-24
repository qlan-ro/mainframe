import { Bot, ChevronDown, House } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { useOverlaysStore } from '@/store/overlays';
import type { ConversationTitle } from './use-conversation-title';

const ICONS = { home: House, bot: Bot, project: null, session: null };

/** Names the open conversation, and opens search to switch to another. */
export function ConversationTitleButton({ title }: { title: ConversationTitle }) {
  const open = useOverlaysStore((s) => s.paletteOpen);
  const setOpen = useOverlaysStore((s) => s.setPaletteOpen);
  const { kind, name, projectName } = title;
  const Icon = ICONS[kind];
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="chat-header-title"
      aria-label={`Switch conversation, now in ${projectName ? `${projectName} / ` : ''}${name}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={() => setOpen(true)}
      className="max-w-full min-w-0 shrink justify-start gap-1.5 px-2 text-body font-medium hover:bg-sidebar-accent"
    >
      {projectName && (
        <>
          <FadeLabel className="max-w-[25cqi] shrink-0 font-normal text-muted-foreground @max-[26rem]/trailing:hidden">
            {projectName}
          </FadeLabel>
          <span aria-hidden className="font-normal text-muted-foreground @max-[26rem]/trailing:hidden">
            /
          </span>
        </>
      )}
      {Icon && <Icon aria-hidden className="text-muted-foreground" />}
      <FadeLabel tooltipDelay={600}>{name}</FadeLabel>
      <ChevronDown aria-hidden className="text-muted-foreground" />
    </Button>
  );
}
