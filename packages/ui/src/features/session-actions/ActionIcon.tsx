import type { ReactNode } from 'react';
import { TitleBarButton } from '@/layout/TitleBarButton';
import { cn } from '@/lib/utils';

interface ActionIconProps {
  label: string;
  /** Why it can't run. It keeps its place and focus, and its tooltip says so. */
  reason?: string;
  /** Extra words for the tooltip of an action that can run. */
  hint?: string;
  lit?: boolean;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}

/** One title bar action. */
export function ActionIcon({ label, reason, hint, lit = false, testId, onClick, children }: ActionIconProps) {
  const more = reason ?? hint;
  const full = more ? `${label.replace(/…$/, '')}. ${more}` : label;
  return (
    <TitleBarButton
      size={lit ? 'sm' : 'icon-sm'}
      testId={testId}
      label={full}
      hint={lit ? full : (more ?? label)}
      aria-disabled={reason ? true : undefined}
      data-lit={lit || undefined}
      data-no-drag
      onClick={reason ? undefined : onClick}
      className={cn(
        lit && 'text-accent-ink hover:text-accent-ink',
        reason && 'opacity-50 hover:bg-transparent hover:text-muted-foreground active:translate-y-0!',
      )}
    >
      {children}
    </TitleBarButton>
  );
}
