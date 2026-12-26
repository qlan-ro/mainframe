import type { ReactNode } from 'react';
import { useAui } from '@assistant-ui/react';
import { SessionMenuExtras, showMenu, useSessionMenu } from '@/features/chat/thread/session-menu';
import { useChatHeaderParentLink } from '@/features/chat/thread/use-chat-header-parent-link';
import { SessionContextMenu } from '@/features/sessions/SessionContextMenu';
import { SessionRowRename } from '@/features/sessions/SessionRowRename';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { ConversationMenuButton, InMenuSlot } from './ConversationMenu';

interface SessionTabMenuProps {
  tabId: string;
  item: SessionItem;
  /** Rows only a tab has, before and after the ones every session menu shares. */
  first: ReactNode;
  last: ReactNode;
}

/** The menu the session has in the chat column, for the same session in a workspace tab. */
export function SessionTabMenu({ tabId, item, first, last }: SessionTabMenuProps) {
  const aui = useAui();
  const { actions, renaming, setRenaming, anchor, schedule, afterClose } = useSessionMenu(item);
  const parent = useChatHeaderParentLink();
  if (renaming)
    return (
      <InMenuSlot tabId={tabId}>
        <div className="flex w-40 items-center px-1">
          <SessionRowRename
            initialTitle={item.title ?? 'Untitled session'}
            onCancel={() => setRenaming(false)}
            onCommit={(name) => {
              void aui.threadListItem.rename(name);
              setRenaming(false);
            }}
          />
        </div>
      </InMenuSlot>
    );
  return (
    <InMenuSlot tabId={tabId}>
      <SessionContextMenu
        {...actions}
        pinned={item.custom.pinned}
        temporary={item.custom.temporary}
        onRename={() => schedule('rename')}
        onTags={() => schedule('tags')}
        onCloseAutoFocus={afterClose}
        extra={
          <>
            {first}
            <SessionMenuExtras parent={parent} sideChat={item.custom.delegation == null} />
            {last}
          </>
        }
      >
        <ConversationMenuButton ref={anchor} tabId={tabId} aria-haspopup="menu" onClick={showMenu} />
      </SessionContextMenu>
    </InMenuSlot>
  );
}
