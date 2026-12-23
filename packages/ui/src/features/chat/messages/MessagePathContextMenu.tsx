/**
 * MessagePathContextMenu — wraps a message's rendered parts so right-clicking
 * a `[data-file-path]` pill (tool-card file paths) offers copy actions.
 *
 * The wrapper is a flex column: ContextMenuTrigger takes a single child, and a
 * message's entries are siblings.
 *
 * Right-clicking anywhere else in the message (prose, a code block, a
 * selection) must fall through to the webview's OWN menu — Copy / Look Up /
 * Search are the only useful actions there, and this wrapper spans the whole
 * message. See `suppressRadixTrigger` for how that fall-through is kept.
 */
import { useContext, useRef, useState, type ContextType, type ReactNode } from 'react';
import { NativeLinkActions, fileActions } from '../links/native-link-actions';
import { FolderOpen } from 'lucide-react';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import { useMenuCopyFeedback } from '@/lib/ui/use-menu-copy-feedback';
import { CopyMenuItem } from '@/lib/ui/CopyMenuItem';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { toFileRef } from '@/lib/files/file-ref';
import { useFileBases } from '../tools/chat-file-bases';
import { useOpenFile } from '../tools/chat-tool-context';
import { useLongPress } from '@/lib/ui/use-long-press';

/**
 * Stop Radix from opening this trigger WITHOUT stopping the native menu.
 *
 * `ContextMenuTrigger` runs its own handler through `composeEventHandlers`,
 * which skips it — the open AND the `event.preventDefault()` that kills the
 * webview's menu — only when the event is already default-prevented. Calling
 * `preventDefault()` ourselves would suppress the native menu too, leaving a
 * right-click on prose with no menu at all. Flipping the flag on the SYNTHETIC
 * event is precisely what React's own `preventDefault` does, minus the
 * `nativeEvent.preventDefault()` we must not make. (Radix has no controlled
 * `open`, and its `disabled` prop is read at render — too late to decide from
 * the event.) Pinned by the fall-through tests in this component's suite.
 */
function suppressRadixTrigger(event: React.MouseEvent): void {
  event.defaultPrevented = true;
}

const pathAt = (target: EventTarget) =>
  (target as HTMLElement).closest<HTMLElement>('[data-file-path]')?.dataset.filePath ?? null;

type ShowActions = NonNullable<ContextType<typeof NativeLinkActions>>;

/** The phone's version: holding a path offers the same actions in its own sheet. */
function PathHold({ showActions, children }: { showActions: ShowActions; children: ReactNode }) {
  const path = useRef<string | null>(null);
  const bases = useFileBases();
  const { openFile } = useOpenFile();
  const { onPointerDown, ...hold } = useLongPress(() => {
    if (path.current == null) return false;
    const pressed = path.current;
    const { relative, absolute = relative } = toFileRef(pressed, bases);
    showActions(
      absolute,
      fileActions(absolute, relative, () => openFile(pressed)),
    );
  });
  return (
    <div
      {...hold}
      onPointerDown={(event) => {
        path.current = pathAt(event.target);
        onPointerDown(event);
      }}
      className="flex min-w-0 flex-col"
    >
      {children}
    </div>
  );
}

export function MessagePathContextMenu({ children }: { children: ReactNode }) {
  const showActions = useContext(NativeLinkActions);
  return showActions ? (
    <PathHold showActions={showActions}>{children}</PathHold>
  ) : (
    <PathContextMenu>{children}</PathContextMenu>
  );
}

function PathContextMenu({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null);
  const bases = useFileBases();
  const { openFile } = useOpenFile();
  const { statusFor, handleOpenChange, onCopySelect } = useMenuCopyFeedback();

  const handleContextMenu = (e: React.MouseEvent) => {
    const hasSelection = Boolean(window.getSelection()?.toString().trim());
    const next = hasSelection ? null : pathAt(e.target);
    setPath(next);
    if (next == null) suppressRadixTrigger(e);
  };

  const ref = path != null ? toFileRef(path, bases) : null;
  const absolute = ref ? (ref.absolute ?? ref.relative) : '';
  const relative = ref?.relative ?? '';

  const copyAbsolute = onCopySelect('tool-card-path-copy-absolute', () => writeToClipboard(absolute));
  const copyRelative = onCopySelect('tool-card-path-copy-relative', () => writeToClipboard(relative));
  const handleOpen = () => {
    if (path != null) openFile(path);
  };

  return (
    <ContextMenu onOpenChange={handleOpenChange}>
      <ContextMenuTrigger asChild onContextMenu={handleContextMenu}>
        <div data-testid="chat-message-menu-trigger" className="flex min-w-0 flex-col">
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem data-testid="tool-card-path-open" onSelect={handleOpen}>
            <FolderOpen />
            Open file
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <CopyMenuItem
            testId="tool-card-path-copy-absolute"
            label="Copy absolute path"
            status={statusFor('tool-card-path-copy-absolute')}
            onSelect={copyAbsolute}
          />
          <CopyMenuItem
            testId="tool-card-path-copy-relative"
            label="Copy relative path"
            status={statusFor('tool-card-path-copy-relative')}
            onSelect={copyRelative}
          />
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
