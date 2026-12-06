/**
 * The one link of a reply (T1d): blue, underlined, its address in a tooltip and
 * the ways to open it in the context menu. A raw URL is set in mono.
 */
import { useContext } from 'react';
import { NativeComposerContext } from '../thread/native-composer-context';
import {
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type Ref,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { CopyMenuItem } from '@/lib/ui/CopyMenuItem';
import { useMenuCopyFeedback, type UseMenuCopyFeedback } from '@/lib/ui/use-menu-copy-feedback';
import { LINK_MENU_ROWS, httpLinkHref, useCopyHref, type LinkMenuRowKey } from '../parts/link-menu-actions';
import { LinkPreview } from './LinkPreview';
import { useLinkDragSelect } from '../parts/link-drag-select';

export interface LinkAnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  onOpen: () => void;
  onOpenIn: (key: LinkMenuRowKey) => void;
  destination?: string;
  /** More context-menu groups, above "Copy link". */
  menu?: ReactNode;
}

const ROW_TEST_IDS: Record<LinkMenuRowKey, string> = {
  'open-in-app': 'chat-link-open-in-app',
  'open-browser': 'chat-link-open',
};

const isRaw = (children: ReactNode, href: string) =>
  typeof children === 'string' && (children === href || `${children}/` === href);

interface LinkMenuProps extends Pick<LinkAnchorProps, 'href' | 'onOpenIn' | 'menu'> {
  feedback: UseMenuCopyFeedback;
}

function LinkMenu({ href, onOpenIn, menu, feedback }: LinkMenuProps) {
  const { copy } = useCopyHref(href);
  const { statusFor, onCopySelect } = feedback;
  const rows = LINK_MENU_ROWS.filter((row) => row.key !== 'open-in-app' || httpLinkHref(href));
  return (
    <ContextMenuContent>
      <ContextMenuGroup>
        {rows.map((row) => (
          <ContextMenuItem key={row.key} data-testid={ROW_TEST_IDS[row.key]} onSelect={() => onOpenIn(row.key)}>
            <row.icon />
            {row.label}
          </ContextMenuItem>
        ))}
      </ContextMenuGroup>
      {menu}
      <ContextMenuGroup>
        <CopyMenuItem
          testId="chat-link-copy"
          label="Copy link"
          status={statusFor('copy-link')}
          onSelect={onCopySelect('copy-link', copy)}
        />
      </ContextMenuGroup>
    </ContextMenuContent>
  );
}

interface AnchorTriggerProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  onOpen: () => void;
  anchorRef?: Ref<HTMLAnchorElement>;
  destination?: string;
}

function AnchorTrigger({ href, onOpen, children, className, anchorRef, destination, ...props }: AnchorTriggerProps) {
  const { onMouseDown, endedDrag } = useLinkDragSelect();
  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    if (!endedDrag()) onOpen();
  };
  const trigger = (
    <ContextMenuTrigger asChild className="select-text">
      <a
        {...props}
        ref={anchorRef}
        href={href}
        data-testid="chat-link"
        className={cn(
          'mf-link rounded-sm focus-visible:focus-line',
          isRaw(children, href) && 'font-mono mf-link-mono',
          className,
        )}
        onClick={handleClick}

        // stopPropagation only, never preventDefault: Radix composes a
        // nested trigger's own onContextMenu with checkForDefaultPrevented,
        // so calling preventDefault here would also block THIS link's menu.
        onContextMenu={(event) => event.stopPropagation()}
        // A drag starting here selects text instead of dragging the link (#396).
        draggable={false}
        onMouseDown={onMouseDown}
      >
        {children}
      </a>
    </ContextMenuTrigger>
  );
  if (!destination) return <TooltipTrigger asChild>{trigger}</TooltipTrigger>;
  return (
    <LinkPreview label="Server destination" preview={destination}>
      {trigger}
    </LinkPreview>
  );
}

function WebAddress({
  href,
  children,
}: {
  href: string;
  children: (props: Pick<AnchorTriggerProps, 'anchorRef' | 'onBlur'>) => ReactElement;
}) {
  const { copied, copy } = useCopyHref(href);
  const [tipOpen, setTipOpen] = useState(false);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  return (
    <Tooltip open={tipOpen} onOpenChange={setTipOpen}>
      {children({
        anchorRef: link,
        onBlur: (event) => {
          if (place?.contains(event.relatedTarget)) event.preventDefault();
        },
      })}
      <span ref={setPlace} />
      <TooltipContent
        container={place}
        data-chat-link-tooltip
        className="max-w-sm flex-col items-start gap-0.5 font-sans font-normal break-all not-italic select-none"
        onEscapeKeyDown={() => {
          if (place?.contains(document.activeElement)) link.current?.focus();
        }}
      >
        <div className="flex w-full items-center gap-2">
          <span className="min-w-0 truncate">{href}</span>
          <button
            type="button"
            data-testid="chat-link-copy-url"
            onBlur={(event) => event.relatedTarget !== link.current && setTipOpen(false)}
            onClick={(event) => void copy(event)}
            className="shrink-0 rounded-sm bg-accent px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:focus-line"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

export function LinkAnchor({ onOpen, onOpenIn, menu, destination, ...anchor }: LinkAnchorProps): ReactElement {
  const feedback = useMenuCopyFeedback();
  const touch = useContext(NativeComposerContext);
  if (touch) {
    return (
      <a
        {...anchor}
        draggable={false}
        data-testid="chat-link"
        className={cn(
          'mf-link rounded-sm focus-visible:focus-line',
          isRaw(anchor.children, anchor.href) && 'font-mono mf-link-mono',
          anchor.className,
        )}
      />
    );
  }
  const menuContent = <LinkMenu href={anchor.href} onOpenIn={onOpenIn} menu={menu} feedback={feedback} />;
  return (
    <ContextMenu onOpenChange={feedback.handleOpenChange}>
      {destination ? (
        <AnchorTrigger {...anchor} onOpen={onOpen} destination={destination} />
      ) : (
        <WebAddress href={anchor.href}>
          {(triggerProps) => <AnchorTrigger {...anchor} onOpen={onOpen} {...triggerProps} />}
        </WebAddress>
      )}
      {menuContent}
    </ContextMenu>
  );
}
