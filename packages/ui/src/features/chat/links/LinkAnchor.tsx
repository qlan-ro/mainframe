/**
 * The one link of a reply (T1d): blue, underlined, its address in a tooltip and
 * the ways to open it in the context menu. A raw URL is set in mono.
 */
import {
  useContext,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type Ref,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils';
import { TooltipTrigger } from '@/components/ui/tooltip';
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
import { LinkAddress } from './LinkAddress';
import { NativeLinkActions, type LinkAction } from './native-link-actions';
import { TouchLink } from './TouchLink';
import { useLinkDragSelect } from '../parts/link-drag-select';

export interface LinkAnchorProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  onOpen: () => void;
  onOpenIn: (key: LinkMenuRowKey) => void;
  /** Where the link really goes, when that is not its href: shown in the tooltip and copied. */
  address?: string;
  /** More context-menu groups, above "Copy link". */
  menu?: ReactNode;
  /** The same, for the phone's sheet. */
  actions?: LinkAction[];
}

const ROW_TEST_IDS: Record<LinkMenuRowKey, string> = {
  'open-in-app': 'chat-link-open-in-app',
  'open-browser': 'chat-link-open',
};

const isRaw = (children: ReactNode, href: string) =>
  typeof children === 'string' && (children === href || `${children}/` === href);

const linkClass = ({ children, href, className }: Pick<LinkAnchorProps, 'children' | 'href' | 'className'>) =>
  cn('mf-link rounded-sm focus-visible:focus-line', isRaw(children, href) && 'font-mono mf-link-mono', className);

interface LinkMenuProps extends Pick<LinkAnchorProps, 'href' | 'onOpenIn' | 'menu'> {
  address: string;
  feedback: UseMenuCopyFeedback;
}

function LinkMenu({ href, address, onOpenIn, menu, feedback }: LinkMenuProps) {
  const { copy } = useCopyHref(address);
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
}

function AnchorTrigger({ href, onOpen, children, className, anchorRef, ...props }: AnchorTriggerProps) {
  const { onMouseDown, endedDrag } = useLinkDragSelect();
  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    if (!endedDrag()) onOpen();
  };
  return (
    <TooltipTrigger asChild>
      <ContextMenuTrigger asChild className="select-text">
        <a
          {...props}
          ref={anchorRef}
          href={href}
          data-testid="chat-link"
          className={linkClass({ children, href, className })}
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
    </TooltipTrigger>
  );
}

export function LinkAnchor({
  onOpen,
  onOpenIn,
  menu,
  actions = [],
  address,
  ...anchor
}: LinkAnchorProps): ReactElement {
  const feedback = useMenuCopyFeedback();
  const showActions = useContext(NativeLinkActions);
  const destination = address ?? anchor.href;
  if (showActions) {
    const open: LinkAction[] = httpLinkHref(anchor.href)
      ? [{ label: 'Open in browser', run: () => onOpenIn('open-browser') }]
      : [];
    const hold = () => showActions(destination, [...open, ...actions, { label: 'Copy link', copy: destination }]);
    return (
      <TouchLink {...anchor} data-testid="chat-link" className={linkClass(anchor)} onOpen={onOpen} onHold={hold} />
    );
  }
  return (
    <ContextMenu onOpenChange={feedback.handleOpenChange}>
      <LinkAddress address={destination}>
        {(triggerProps) => (
          <AnchorTrigger
            {...anchor}
            onOpen={onOpen}
            {...triggerProps}
            onAuxClick={(event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              onOpenIn('open-browser');
            }}
          />
        )}
      </LinkAddress>
      <LinkMenu href={anchor.href} address={destination} onOpenIn={onOpenIn} menu={menu} feedback={feedback} />
    </ContextMenu>
  );
}
