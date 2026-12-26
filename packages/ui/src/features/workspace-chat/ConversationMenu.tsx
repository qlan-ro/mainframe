import { useCallback, type ReactNode } from 'react';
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

export function ConversationMenu({ tabId, children }: { tabId: string; children: ReactNode }) {
  const slot = useSlots((s) => s[tabId]);
  if (!slot) return null;
  return createPortal(
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          data-testid={`workspace-actions-${tabId}`}
          aria-label="Conversation actions"
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>,
    slot,
  );
}
