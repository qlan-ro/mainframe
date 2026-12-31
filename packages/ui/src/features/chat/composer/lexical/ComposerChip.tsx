'use client';

/**
 * One atomic token in a chip field: `/command`, `/skill`, `@file`, `@dir`, a
 * typed `@path` or a `@session`. Rendered by react-lexical's `DirectiveNode`, a
 * non-editable inline decorator, so the caret steps over it in one move and
 * Backspace removes it whole.
 *
 * The shape is the transcript's session chip (`user-directive-renderers.tsx`):
 * the toolbar's outline-badge geometry, 20 px tall, a `muted` fill and a
 * hairline, mono 12 px. So a token reads as the same object before and after
 * it is sent. The colour is the overlay's token colour (`render-highlights`):
 * Blue Ink for commands and paths, the directive hues for skills and sessions.
 * A long path truncates; its full text is the chip's title and accessible name.
 */
import { BotFace } from '@/components/ui/bot-face';
import { FadeLabel } from '@/components/ui/fade-label';
import type { DirectiveChipProps } from '@assistant-ui/react-lexical';
import type { BotFace as Face } from '@qlan-ro/mainframe-types';
import { AtSignIcon, FileIcon, FolderIcon, KeyRound, MessageSquare, Wrench } from 'lucide-react';
import { isBotMentionType, mentionedBot, SHARED_BOT } from '../bot-mention-items';
import { useBotMentions } from '../bot-mentions';
import { nameInToken } from '@/features/credentials/key-token';
import { cn } from '@/lib/utils';

const ICONS: Record<string, typeof FileIcon> = {
  command: Wrench,
  skill: Wrench,
  file: FileIcon,
  mention: FileIcon,
  directory: FolderIcon,
  session: MessageSquare,
  credential: KeyRound,
};

const TINT: Record<string, string> = {
  skill: 'text-mf-directive-skill',
  session: 'text-mf-directive-session',
};

export function ComposerChip({ directiveId, directiveType, label }: DirectiveChipProps) {
  const bot = mentionedBot(useBotMentions()?.bots, directiveId);
  return <ChipLabel directiveType={directiveType} label={label} face={bot?.face} />;
}

export function ChipLabel({
  directiveType,
  label,
  face,
  mirror,
}: Pick<DirectiveChipProps, 'directiveType' | 'label'> & { face?: Face; mirror?: boolean }) {
  const Icon = ICONS[directiveType] ?? AtSignIcon;
  return (
    <span
      data-testid={mirror ? undefined : `composer-chip-${directiveType}`}
      data-directive-type={directiveType}
      className={cn(
        'mx-px inline-flex h-5 min-w-0 items-center gap-1 rounded-4xl border border-border bg-muted px-1.5 align-[-3px] font-mono text-xs leading-none font-normal select-none',
        directiveType === SHARED_BOT ? 'max-w-full' : 'max-w-[230px]',
        TINT[directiveType] ?? 'text-accent-ink',
      )}
    >
      {isBotMentionType(directiveType) ? (
        <BotFace face={face} size={16} />
      ) : (
        <Icon size={12} className="shrink-0" aria-hidden />
      )}
      <FadeLabel tabIndex={-1}>{directiveType === 'credential' ? nameInToken(label) : label}</FadeLabel>
      {directiveType === SHARED_BOT && <span className="shrink-0 text-muted-foreground">Shared</span>}
    </span>
  );
}
