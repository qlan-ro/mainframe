import { useCallback, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent } from '@/components/ui/dropdown-menu';

const useSlots = create<Record<string, HTMLElement | undefined>>(() => ({}));

export function ConversationMenuSlot({ tabId }: { tabId: string }) {
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      useSlots.setState((previous) => {
        const next = { ...previous };
        if (element) next[tabId] = element;
        else delete next[tabId];
        return next;
      }, true);
    },
    [tabId],
  );
  return <div data-no-drag ref={ref} className="shrink-0 empty:hidden" />;
}

/** Puts a tab's menu in the title bar, beside the tabs, while the tab is in front. */
export function InMenuSlot({ tabId, children }: { tabId: string; children: ReactNode }) {
  const slot = useSlots((s) => s[tabId]);
  return slot ? createPortal(children, slot) : null;
}

export function ConversationMenuButton({ tabId, ...props }: { tabId: string } & ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-testid={`workspace-actions-${tabId}`}
      aria-label="Conversation actions"
      {...props}
    >
      <Ellipsis />
    </Button>
  );
}

export function ConversationMenu({ tabId, children }: { tabId: string; children: ReactNode }) {
  return (
    <InMenuSlot tabId={tabId}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ConversationMenuButton tabId={tabId} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </InMenuSlot>
  );
}
