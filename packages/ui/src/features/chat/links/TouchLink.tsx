/** A reply's link on the phone: a tap opens it, a hold offers what the desktop's tooltip and menu do. */
import type { AnchorHTMLAttributes, ReactElement } from 'react';
import { useLongPress } from '@/lib/ui/use-long-press';

interface TouchLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  onOpen: () => void;
  onHold: () => void;
}

export function TouchLink({ onOpen, onHold, ...anchor }: TouchLinkProps): ReactElement {
  const hold = useLongPress(onHold);
  return (
    <a
      {...anchor}
      {...hold}
      data-chat-link
      draggable={false}
      onContextMenu={(event) => event.preventDefault()}
      onClick={(event) => {
        event.preventDefault();
        onOpen();
      }}
    />
  );
}
