import { useRef, useState, type MouseEvent as ClickEvent } from 'react';
import { useAui } from '@assistant-ui/react';
import { ChevronDown, Ellipsis, Search, CornerLeftUp, Folder } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContextMenuItem } from '@/components/ui/context-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { useOverlaysStore } from '@/store/overlays';
import { useOpenBot } from '@/features/projects/bot-directory';
import { SessionActions } from '@/features/session-actions/SessionActions';
import { SessionContextMenu } from '@/features/sessions/SessionContextMenu';
import { SessionRowRename } from '@/features/sessions/SessionRowRename';
import { useRowActions } from '@/features/sessions/sidebar/use-row-actions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { findSession, useSessionItems } from '../orchestration/use-session-items';
import { useChatHeaderParentLink } from './use-chat-header-parent-link';
import { ConversationTitleButton } from './ConversationTitleButton';
import type { ConversationTitle } from './use-conversation-title';

const search = () => useOverlaysStore.getState().setPaletteOpen(true);
type PathProps = { title: ConversationTitle; parent: ReturnType<typeof useChatHeaderParentLink>; project: () => void };

function PathLinks({ title, parent, project }: PathProps) {
  return (
    <div className="flex min-w-0 shrink items-center text-muted-foreground empty:hidden @max-[26rem]/trailing:hidden">
      {title.projectName && (
        <>
          <Button
            variant="ghost"
            size="sm"
            data-testid="session-action-project"
            className="max-w-[18cqi] min-w-0 shrink px-1 font-normal"
            onClick={project}
          >
            <FadeLabel tooltipDelay={600}>{title.projectName}</FadeLabel>
          </Button>
          /
        </>
      )}
      {parent && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="max-w-[18cqi] min-w-0 shrink px-1 font-normal"
            data-testid="session-action-parent"
            disabled={!parent.onActivate}
            aria-label={'Open parent session. ' + parent.text}
            onClick={parent.onActivate}
          >
            <FadeLabel tooltipDelay={600}>{parent.name ?? parent.text}</FadeLabel>
          </Button>
          /
        </>
      )}
    </div>
  );
}

function MoreActions({ title, parent, project, narrow }: PathProps & { narrow: boolean }) {
  return (
    <>
      {narrow && title.projectName && (
        <ContextMenuItem data-testid="session-menu-project" onSelect={project}>
          <Folder />
          {title.projectName}
        </ContextMenuItem>
      )}
      {parent && (
        <ContextMenuItem data-testid="session-menu-parent" disabled={!parent.onActivate} onSelect={parent.onActivate}>
          <CornerLeftUp />
          {parent.onActivate ? 'Open parent session' : parent.text}
        </ContextMenuItem>
      )}
      <SessionActions menu narrow={narrow} />
      <ContextMenuItem data-testid="session-menu-search" onSelect={search}>
        <Search />
        Search
      </ContextMenuItem>
    </>
  );
}

function showMenu(event: ClickEvent<HTMLButtonElement>) {
  const button = event.currentTarget;
  const { left, bottom } = button.getBoundingClientRect();
  button.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left, clientY: bottom }),
  );
}

function useNamedSession(title: ConversationTitle, item: SessionItem) {
  const aui = useAui();
  const actions = useRowActions(item);
  const open = useOpenBot();
  const parent = useChatHeaderParentLink();
  const path = {
    title,
    parent,
    project: () => {
      if (title.projectId) void open(title.projectId);
    },
  };
  const [renaming, setRenaming] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const pending = useRef<null | 'rename' | 'tags'>(null);
  function schedule(action: 'rename' | 'tags') {
    pending.current = action;
  }
  function afterClose() {
    const next = pending.current;
    pending.current = null;
    if (next === 'rename') setRenaming(true);
    if (next === 'tags') actions.onTags(anchor.current?.getBoundingClientRect());
    return !!next;
  }
  return { aui, actions, path, renaming, setRenaming, narrow, setNarrow, more, anchor, schedule, afterClose };
}

function NamedSession({ title, item }: { title: ConversationTitle; item: SessionItem }) {
  const { aui, actions, path, renaming, setRenaming, narrow, setNarrow, more, anchor, schedule, afterClose } =
    useNamedSession(title, item);
  if (renaming)
    return (
      <SessionRowRename
        initialTitle={title.name}
        onCancel={() => setRenaming(false)}
        onCommit={(name) => {
          void aui.threadListItem.rename(name);
          setRenaming(false);
        }}
      />
    );
  return (
    <div className="flex min-w-0 flex-1 items-center">
      <PathLinks {...path} />
      <SessionContextMenu
        {...actions}
        pinned={item.custom.pinned}
        temporary={item.custom.temporary}
        vendorSessionId={item.custom.vendorSessionId}
        onRename={() => schedule('rename')}
        onTags={() => schedule('tags')}
        onCloseAutoFocus={afterClose}
        onOpenChange={(visible) => {
          if (visible) setNarrow(!!more.current?.offsetWidth);
        }}
        extra={<MoreActions {...path} narrow={narrow} />}
      >
        <div className="flex min-w-0 items-center rounded-md data-[state=open]:bg-sidebar-accent">
          <TitleButtons anchor={anchor} more={more} title={title} />
        </div>
      </SessionContextMenu>
      <TitleBarButton testId="session-search" label="Search" hint="Search (⌘K)" onClick={search}>
        <Search />
      </TitleBarButton>
    </div>
  );
}

function TitleButtons({
  anchor,
  more,
  title,
}: Pick<ReturnType<typeof useNamedSession>, 'anchor' | 'more'> & { title: ConversationTitle }) {
  return (
    <>
      <Button
        ref={anchor}
        data-testid="chat-header-title"
        variant="ghost"
        size="sm"
        aria-haspopup="menu"
        onClick={showMenu}
        className="min-w-0 shrink gap-1 px-2 text-body"
      >
        <FadeLabel tooltipDelay={600}>{title.name}</FadeLabel>
        <ChevronDown className="@max-[26rem]/trailing:hidden" />
      </Button>
      <TitleBarButton
        ref={more}
        testId="session-more"
        label="More session actions"
        className="@[26rem]/trailing:hidden"
        onClick={showMenu}
      >
        <Ellipsis />
      </TitleBarButton>
    </>
  );
}

export function SessionTitle({ title }: { title: ConversationTitle }) {
  const item = findSession(useSessionItems(), title.chatId ?? '');
  return item?.status === 'regular' ? (
    <NamedSession title={title} item={item} />
  ) : (
    <ConversationTitleButton title={title} />
  );
}
