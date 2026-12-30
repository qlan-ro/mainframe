import { useRef, useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { ChevronDown, Ellipsis, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';
import { FadeName } from '../parts/FadeName';
import { FadeLabel } from '@/components/ui/fade-label';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { useOpenBot } from '@/features/projects/bot-directory';
import { SessionContextMenu } from '@/features/sessions/SessionContextMenu';
import { SessionRowRename } from '@/features/sessions/SessionRowRename';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { findSession, useSessionItems } from '../orchestration/use-session-items';
import { useChatHeaderParentLink } from './use-chat-header-parent-link';
import { ConversationTitleButton } from './ConversationTitleButton';
import { openSearch, SessionMenuExtras, showMenu, useSessionMenu } from './session-menu';
import type { ConversationTitle } from './use-conversation-title';

type PathProps = {
  title: ConversationTitle;
  parent: ReturnType<typeof useChatHeaderParentLink>;
  project: () => void;
  className?: string;
};

function PathLinks({ title, parent, project, className }: PathProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 shrink items-center text-muted-foreground empty:hidden @max-[26rem]/trailing:hidden',
        className,
      )}
    >
      {title.projectName && (
        <>
          <Hint label="Open the project page">
            <Button
              variant="ghost"
              data-testid="session-action-project"
              className="max-w-[18cqi] min-w-0 shrink px-1 font-normal"
              onClick={project}
            >
              <FadeName>{title.projectName}</FadeName>
            </Button>
          </Hint>
          /
        </>
      )}
      {parent && (
        <>
          <Hint label={parent.text}>
            <Button
              variant="ghost"
              className="max-w-[18cqi] min-w-0 shrink px-1 font-normal"
              data-testid="session-action-parent"
              disabledReason={parent.onActivate ? undefined : parent.text}
              aria-label={'Open parent session. ' + parent.text}
              onClick={parent.onActivate}
            >
              <FadeName>{parent.name ?? parent.text}</FadeName>
            </Button>
          </Hint>
          /
        </>
      )}
    </div>
  );
}

function useNamedSession(title: ConversationTitle, item: SessionItem) {
  const aui = useAui();
  const [renaming, setRenaming] = useState(false);
  const menu = useSessionMenu(item, () => setRenaming(true));
  const open = useOpenBot();
  const parent = useChatHeaderParentLink();
  const path = {
    title,
    parent,
    project: () => {
      if (title.projectId) void open(title.projectId);
    },
  };
  const [narrow, setNarrow] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  return { aui, path, renaming, setRenaming, narrow, setNarrow, more, ...menu };
}

function NamedSession({ title, item }: { title: ConversationTitle; item: SessionItem }) {
  const { aui, actions, path, renaming, setRenaming, narrow, setNarrow, more, anchor, schedule, afterClose } =
    useNamedSession(title, item);
  if (renaming)
    return (
      <div className="flex min-w-0 flex-1 items-center">
        <PathLinks {...path} className="shrink-0" />
        <SessionRowRename
          className="ml-1 h-6 max-w-72 rounded-md text-body font-medium"
          initialTitle={title.name}
          onCancel={() => setRenaming(false)}
          onCommit={(name) => {
            void aui.threadListItem.rename(name);
            setRenaming(false);
          }}
        />
      </div>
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
        extra={
          <SessionMenuExtras
            parent={path.parent}
            projectName={narrow ? title.projectName : undefined}
            project={path.project}
            sideChat={narrow}
          />
        }
      >
        <div className="flex min-w-0 items-center rounded-md data-[state=open]:bg-sidebar-accent">
          <TitleButtons anchor={anchor} more={more} title={title} />
        </div>
      </SessionContextMenu>
      <TitleBarButton testId="session-search" label="Search" shortcut="app.search-palette" onClick={openSearch}>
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
        aria-haspopup="menu"
        onClick={showMenu}
        className="min-w-0 shrink gap-1 px-2 text-body"
      >
        <FadeLabel>{title.name}</FadeLabel>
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
