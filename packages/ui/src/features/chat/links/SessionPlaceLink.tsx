import { useContext, type AnchorHTMLAttributes, type ReactElement } from 'react';
import type { SessionPlace } from '@qlan-ro/mainframe-client-core/api/session-link';
import { openSessionPlace } from '@/features/sessions/open-session-place';
import { NativeSessionNavigation } from '../thread/native-session-navigation';

interface Props extends AnchorHTMLAttributes<HTMLAnchorElement> {
  place: SessionPlace;
}

/** Goes to the session it names, at the message it names. */
export function SessionPlaceLink({ place, ...props }: Props): ReactElement {
  const native = useContext(NativeSessionNavigation);
  return (
    <a
      {...props}
      className="mf-link"
      data-testid="chat-session-place-link"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (native) native(place.chatId, 'place');
        else void openSessionPlace(place);
      }}
    />
  );
}
