import { useRef, type MouseEvent as ClickEvent } from 'react';
import { CornerLeftUp, Folder, Search } from 'lucide-react';
import { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@/components/ui/context-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { useRowActions } from '@/features/sessions/sidebar/use-row-actions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useOverlaysStore } from '@/store/overlays';
import type { useChatHeaderParentLink } from './use-chat-header-parent-link';

export const openSearch = () => useOverlaysStore.getState().setPaletteOpen(true);

/** Opens the menu around a button from a plain click, under the button. */
export function showMenu(event: ClickEvent<HTMLButtonElement>) {
  const button = event.currentTarget;
  const { left, bottom } = button.getBoundingClientRect();
  button.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left, clientY: bottom }),
  );
}

/** What an open session's own menu does. Rename and Tags start once the menu has closed and let go of the focus. */
export function useSessionMenu(item: SessionItem, rename: () => void) {
  const actions = useRowActions(item);
  const anchor = useRef<HTMLButtonElement>(null);
  const pending = useRef<null | 'rename' | 'tags'>(null);
  function schedule(action: 'rename' | 'tags') {
    pending.current = action;
  }
  function afterClose() {
    const next = pending.current;
    pending.current = null;
    if (next === 'rename') rename();
    if (next === 'tags') actions.onTags(anchor.current?.getBoundingClientRect());
    return !!next;
  }
  return { actions, anchor, schedule, afterClose };
}

interface SessionMenuExtrasProps {
  parent: ReturnType<typeof useChatHeaderParentLink>;
  /** The project's name, where nothing beside the menu shows it. */
  projectName?: string;
  project?: () => void;
  /** Whether the side chat has no button of its own next to the menu. */
  sideChat: boolean;
}

/** The rows an open session's menu has beyond those of its sidebar row. */
export function SessionMenuExtras({ parent, projectName, project, sideChat }: SessionMenuExtrasProps) {
  const searchKey = useKeybindingsStore(() => chordHint('app.search-palette'));
  return (
    <>
      {projectName && (
        <ContextMenuItem data-testid="session-menu-project" onSelect={project}>
          <Folder />
          <FadeLabel className="max-w-60">{`Open project “${projectName}”`}</FadeLabel>
        </ContextMenuItem>
      )}
      {parent && (
        <ContextMenuItem
          data-testid="session-menu-parent"
          disabledReason={parent.onActivate ? undefined : parent.text}
          onSelect={parent.onActivate}
        >
          <CornerLeftUp />
          <FadeLabel className="max-w-60">{parent.name ? `Open “${parent.name}”` : 'Open parent session'}</FadeLabel>
        </ContextMenuItem>
      )}
      <SessionActions menu narrow={sideChat} />
      <ContextMenuSeparator />
      <ContextMenuItem data-testid="session-menu-search" onSelect={openSearch}>
        <Search />
        Search
        <ContextMenuShortcut>{searchKey}</ContextMenuShortcut>
      </ContextMenuItem>
    </>
  );
}
