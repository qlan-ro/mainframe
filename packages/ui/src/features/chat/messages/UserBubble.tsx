import type { ReactNode } from 'react';
import { Bubble, BubbleContent } from '@/components/ui/bubble';

interface UserBubbleProps {
  children: ReactNode;
  attribution?: ReactNode;
  testId?: string;
}

export function UserBubble({ children, attribution, testId }: UserBubbleProps) {
  return (
    <Bubble variant="muted" align="end" className="mf-tr-bubble max-w-[85%]" data-testid={testId}>
      {attribution}
      <BubbleContent
        data-testid="chat-user-bubble"
        className="mf-prose rounded-[14px] border-0 px-3.5 py-2 wrap-anywhere"
      >
        {children}
      </BubbleContent>
    </Bubble>
  );
}
