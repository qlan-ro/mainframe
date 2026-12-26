'use client';

import { useContext, type AnchorHTMLAttributes, type MouseEvent, type ReactElement } from 'react';
import { FileText, FolderOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuGroup,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import { useMenuCopyFeedback, type UseMenuCopyFeedback } from '@/lib/ui/use-menu-copy-feedback';
import { CopyMenuItem } from '@/lib/ui/CopyMenuItem';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { fileOpenPaths } from '@/lib/files/file-ref';
import type { FileHrefTarget } from '@/lib/files/file-href';
import { useFileBases } from '../tools/chat-file-bases';
import { useOpenFile } from '../tools/chat-tool-context';
import { useLinkDragSelect } from './link-drag-select';
import { TooltipTrigger } from '@/components/ui/tooltip';
import { LinkAddress } from '../links/LinkAddress';
import { NativeLinkActions, fileActions } from '../links/native-link-actions';
import { TouchLink } from '../links/TouchLink';
import { useNativeFileAction } from '@/features/viewers/viewer-file-path';

const LINK_CLASS = 'mf-link rounded-sm wrap-anywhere focus-visible:focus-line';
const PATH_CLASS = 'mf-link-mono font-mono';

interface FileRefMenuProps {
  relative: string;
  absolute: string;
  onOpen: () => void;
  copyFeedback: UseMenuCopyFeedback;
}

/** Its own component, so the daemon is asked about only while the menu is open. */
function RevealInFinderItem({ relative, absolute }: Pick<FileRefMenuProps, 'relative' | 'absolute'>) {
  const { disabledReason, run } = useNativeFileAction(absolute, 'reveal');
  return (
    <ContextMenuItem
      data-testid={`chat-fileref-reveal-${relative}`}
      disabledReason={disabledReason ?? undefined}
      onSelect={() => void run()}
    >
      <FolderOpen />
      Reveal in Finder
    </ContextMenuItem>
  );
}

/** The file's open rows and the two copy-path rows. */
function FileRefMenu({ relative, absolute, onOpen, copyFeedback }: FileRefMenuProps): ReactElement {
  const { statusFor, onCopySelect } = copyFeedback;
  const copyAbsoluteId = `chat-fileref-copy-absolute-${relative}`;
  const copyRelativeId = `chat-fileref-copy-relative-${relative}`;
  const copyAbsolute = onCopySelect(copyAbsoluteId, () => writeToClipboard(absolute));
  const copyRelative = onCopySelect(copyRelativeId, () => writeToClipboard(relative));

  return (
    <ContextMenuContent>
      <ContextMenuGroup>
        <ContextMenuItem data-testid={`chat-fileref-open-${relative}`} onSelect={onOpen}>
          <FileText />
          Open file
        </ContextMenuItem>
        <RevealInFinderItem relative={relative} absolute={absolute} />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <CopyMenuItem
          testId={copyAbsoluteId}
          label="Copy absolute path"
          status={statusFor(copyAbsoluteId)}
          onSelect={copyAbsolute}
        />
        <CopyMenuItem
          testId={copyRelativeId}
          label="Copy relative path"
          status={statusFor(copyRelativeId)}
          onSelect={copyRelative}
        />
      </ContextMenuGroup>
    </ContextMenuContent>
  );
}

interface FileRefLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  fileTarget: FileHrefTarget;
}

export function FileRefLink({ href, fileTarget, className, children, ...props }: FileRefLinkProps): ReactElement {
  const showActions = useContext(NativeLinkActions);
  const bases = useFileBases();
  const { openFile } = useOpenFile();
  const copyFeedback = useMenuCopyFeedback();
  const { onMouseDown, endedDrag } = useLinkDragSelect();

  const { key: relative, absolute = relative } = fileOpenPaths(fileTarget.path, bases);
  const label =
    typeof children === 'string' && children.startsWith(absolute) && /^([:#].*)?$/.test(children.slice(absolute.length))
      ? relative + children.slice(absolute.length)
      : children;
  const linkClass = cn(LINK_CLASS, (children ?? href) === href && PATH_CLASS, className);
  const hasPosition = typeof fileTarget.line === 'number' && typeof fileTarget.character === 'number';
  const position = hasPosition
    ? { line: fileTarget.line as number, character: fileTarget.character as number }
    : undefined;

  const handleOpen = (e?: MouseEvent) => {
    e?.preventDefault();
    if (e && endedDrag()) return;
    openFile(fileTarget.path, position);
  };

  if (showActions)
    return (
      <TouchLink
        {...props}
        href={href}
        data-testid={`chat-fileref-${relative}`}
        className={linkClass}
        onOpen={handleOpen}
        onHold={() => showActions(absolute, fileActions(absolute, relative, handleOpen))}
      >
        {label ?? href}
      </TouchLink>
    );

  return (
    <ContextMenu onOpenChange={copyFeedback.handleOpenChange}>
      <LinkAddress address={absolute}>
        {({ anchorRef, onBlur }) => (
          <TooltipTrigger asChild onBlur={onBlur}>
            <ContextMenuTrigger asChild className="select-text">
              <a
                {...props}
                ref={anchorRef}
                href={href}
                data-testid={`chat-fileref-${relative}`}
                data-file-path={fileTarget.path}
                onClick={handleOpen}
                // stopPropagation only: preventDefault would also block this link's own menu.
                onContextMenu={(e) => e.stopPropagation()}
                // A drag starting here selects text instead of dragging the link (#396).
                draggable={false}
                onMouseDown={onMouseDown}
                className={linkClass}
              >
                {label}
              </a>
            </ContextMenuTrigger>
          </TooltipTrigger>
        )}
      </LinkAddress>
      <FileRefMenu relative={relative} absolute={absolute} onOpen={() => handleOpen()} copyFeedback={copyFeedback} />
    </ContextMenu>
  );
}
