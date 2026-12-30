import { Bot, ChevronDown, House } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { useOverlaysStore } from '@/store/overlays';
import type { ConversationTitle } from './use-conversation-title';

const ICONS = { home: House, bot: Bot, project: null, session: null };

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
  const Icon = ICONS[kind];
  if (nameElsewhere && !projectName) return null;
  return (
    <Button
      variant="ghost"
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
      {!nameElsewhere && Icon && <Icon aria-hidden className="text-muted-foreground" />}
      {!nameElsewhere && (
        <>
          <FadeLabel>{name}</FadeLabel>
          <ChevronDown aria-hidden className="text-muted-foreground" />
        </>
      )}
    </Button>
  );
}
