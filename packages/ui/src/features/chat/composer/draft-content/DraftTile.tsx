'use client';

/**
 * The one shape everything a draft carries has (C14): 172 × 40, a lead, two
 * lines that fade at the edge when they are longer, and a remove ×. The whole
 * text is in the tooltip.
 */
import type { ReactNode } from 'react';
import { FileIcon, XIcon } from 'lucide-react';
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { extTint, fileExtMeta } from '../../messages/file-ext-colors';
import { ComposerHint } from '../composer-card-context';

interface DraftTileProps {
  testId: string;
  state?: React.ComponentProps<typeof Attachment>['state'];
  lead: ReactNode;
  title: ReactNode;
  detail: string;
  /** Paths, selectors and regions are read as code. */
  monoDetail?: boolean;
  /** The whole of it, for the tooltip. */
  full: string;
  /** Controls between the text and the ×. */
  actions?: ReactNode;
  remove: ReactNode;
  children?: ReactNode;
}

/** A shorter fade than the label's own: a tile's lines are 90 px. */
const FADE = 'data-truncated:[mask-image:linear-gradient(to_right,black_calc(100%-14px),transparent)]';

export function DraftTile({
  testId,
  state,
  lead,
  title,
  detail,
  monoDetail,
  full,
  actions,
  remove,
  children,
}: DraftTileProps) {
  return (
    <ComposerHint label={<span className="wrap-anywhere">{full}</span>}>
      <Attachment
        size="sm"
        state={state}
        data-testid={testId}
        className="group/tile h-10 w-43 flex-nowrap gap-2 rounded-[9px] border-transparent bg-queue-well has-data-[slot=attachment-content]:px-0 has-data-[slot=attachment-content]:py-0 has-data-[slot=attachment-media]:p-[0_1px_0_7px]"
      >
        {children}
        {lead}
        <AttachmentContent>
          {typeof title === 'string' ? (
            <AttachmentTitle className={cn('text-small/tight', monoDetail && 'font-normal')}>
              <FadeLabel className={cn(FADE, 'block')}>{title}</FadeLabel>
            </AttachmentTitle>
          ) : (
            title
          )}
          <AttachmentDescription className={cn('mt-0', monoDetail ? 'font-mono text-xs/[1.3]' : 'text-caption/tight')}>
            <FadeLabel className={cn(FADE, 'block')}>{detail}</FadeLabel>
          </AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions className="static">
          {actions}
          {remove}
        </AttachmentActions>
      </Attachment>
    </ComposerHint>
  );
}

/** A file's extension, in its own color; a file without one gets the plain icon. */
export function ExtensionLead({ name }: { name: string }) {
  const meta = fileExtMeta(name);
  const ext = name.includes('.') ? meta.ext.slice(0, 4) : '';
  return (
    <AttachmentMedia
      aria-hidden
      className="group-data-[size=sm]/attachment:w-7 grid size-7 shrink-0 place-items-center rounded-sm font-semibold uppercase"
      // Toward the ink of the theme: the bare hue is too faint for text this small.
      style={{
        fontSize: '0.5625rem',
        lineHeight: 1,
        letterSpacing: '0.02em',
        color: `color-mix(in oklab, ${meta.color} 45%, var(--foreground))`,
        background: extTint(meta.color),
      }}
    >
      {ext || <FileIcon className="size-3.5" />}
    </AttachmentMedia>
  );
}

export function ThumbLead({ src }: { src?: string }) {
  return (
    <AttachmentMedia
      aria-hidden
      variant="image"
      className="size-8 shrink-0 overflow-hidden rounded-sm bg-background ring-1 ring-border ring-inset"
    >
      {src && <img src={src} alt="" className="size-full object-cover" />}
    </AttachmentMedia>
  );
}

/** Above a tile's own overlay (`z-10`), so it stays the thing a press lands on. */
export function RemoveTileButton({
  label,
  ...props
}: { label: string } & React.ComponentProps<typeof AttachmentAction>) {
  return (
    <AttachmentAction
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      className="absolute top-2 right-1 z-20 size-6 bg-queue-well opacity-0 group-hover/tile:opacity-100 group-focus-within/tile:opacity-100 rounded-sm text-muted-foreground hover:bg-sidebar-accent"
      {...props}
    >
      <XIcon className="size-4" />
    </AttachmentAction>
  );
}
