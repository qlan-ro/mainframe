/** Puts a ready message in the composer of the chat a control belongs to, for the person to read and send. */
import { useMemo, type RefObject } from 'react';
import { focusComposerOf } from './focus-composer';
import { joinText } from './draft-content/draft-rest';
import { readLiveComposerState } from './read-live-composer-state';
import { useThreadComposer } from './thread-composer';

export interface ComposerHandoff {
  /** Below what is already typed there. */
  put: (text: string) => void;
  focus: () => void;
}

/** `within` is any element of that chat: it tells a workspace tab's composer from the conversation's. */
export function useComposerHandoff(within: RefObject<Element | null>): ComposerHandoff {
  const threadComposer = useThreadComposer();
  return useMemo(
    () => ({
      put: (text) => {
        const composer = threadComposer();
        composer.setText(joinText(readLiveComposerState(composer).text, text));
      },
      focus: () => focusComposerOf(within.current ?? undefined),
    }),
    [threadComposer, within],
  );
}
