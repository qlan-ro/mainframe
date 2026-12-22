'use client';

import { useContext, type AnchorHTMLAttributes, type MouseEvent, type ReactElement } from 'react';
import { NativeMessageActions } from '@/features/chat/messages/native-message-actions';
import { FolderOpen } from 'lucide-react';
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
import { isShownFile } from '../mentioned-files/mentioned-files';
import { useLinkDragSelect } from './link-drag-select';

import { FilePreview } from '../links/FilePreview';
import { LinkPreview } from '../links/LinkPreview';

const LINK_CLASS = 'mf-link rounded-sm wrap-anywhere focus-visible:focus-line';
const PATH_CLASS = 'mf-link-mono font-mono';

interface FileRefMenuProps {
  relative: string;
  absolute: string;
  onOpen: () => void;
  copyFeedback: UseMenuCopyFeedback;
}

/** Open file + the two copy-path rows — split out to keep FileRefLink's render under 50 lines. */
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
          <FolderOpen />
          Open file
        </ContextMenuItem>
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
  const touch = useContext(NativeMessageActions) !== null;
  const bases = useFileBases();
  const { openFile } = useOpenFile();
  const copyFeedback = useMenuCopyFeedback();
  const { onMouseDown, endedDrag } = useLinkDragSelect();

  const { key: relative, absolute = relative } = fileOpenPaths(fileTarget.path, bases);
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

  if (touch && isShownFile(fileTarget.path))
    return (
      // No href: the phone's page swallows clicks on anything that could navigate it.
      <a
        role="link"
        tabIndex={0}
        data-testid={`chat-fileref-${relative}`}
        className={linkClass}
        onClick={handleOpen}
        onKeyDown={(e) => e.key === 'Enter' && handleOpen()}
      >
        {children ?? href}
      </a>
    );
  if (touch) return <span className={className}>{children ?? href}</span>;

  return (
    <ContextMenu onOpenChange={copyFeedback.handleOpenChange}>
      <LinkPreview label={relative} preview={<FilePreview path={fileTarget.path} />}>
        <ContextMenuTrigger asChild className="select-text">
          <a
            {...props}
            href={href}
            data-testid={`chat-fileref-${relative}`}
            data-file-path={fileTarget.path}
            onClick={handleOpen}
            // stopPropagation only — never preventDefault: a parent
            // MessagePathContextMenu composes its own trigger the same way
            // (see that component), and preventDefault here would suppress
            // THIS link's own menu too.
            onContextMenu={(e) => e.stopPropagation()}
            // A drag starting here selects text instead of dragging the link (#396).
            draggable={false}
            onMouseDown={onMouseDown}
            className={linkClass}
          >
            {children}
          </a>
        </ContextMenuTrigger>
      </LinkPreview>
      <FileRefMenu relative={relative} absolute={absolute} onOpen={() => handleOpen()} copyFeedback={copyFeedback} />
    </ContextMenu>
  );
}
