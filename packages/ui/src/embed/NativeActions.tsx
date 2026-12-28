/** Hands a reply's and a link's actions to the phone's own sheet, and runs the ones that come back. */
import { useEffect, useRef, type ReactNode } from 'react';
import { NativeLinkActions } from '@/features/chat/links/native-link-actions';
import { NativeMessageActions } from '@/features/chat/messages/native-message-actions';
import { post } from './native-bridge';

declare global {
  interface Window {
    mainframeTranscriptAction?: (id: string, index: number) => void;
  }
}

let sequence = 0;

export function NativeActions({ chatId, children }: { chatId: string; children: ReactNode }) {
  const pending = useRef<{ id: string; run: ((() => void) | undefined)[] } | undefined>(undefined);
  useEffect(() => {
    window.mainframeTranscriptAction = (id, index) => {
      if (pending.current?.id !== id) return;
      const run = pending.current.run[index];
      pending.current = undefined;
      run?.();
    };
    return () => {
      delete window.mainframeTranscriptAction;
    };
  }, []);
  const offer = (...run: ((() => void) | undefined)[]) => {
    const id = String(++sequence);
    pending.current = { id, run };
    return id;
  };
  return (
    <NativeMessageActions.Provider
      value={({ action, text, markdown, bookmark }) => {
        if (action) return post({ type: 'message-actions', chatId, action, text, markdown });
        const id = offer(bookmark?.toggle);
        const label = bookmark?.label === 'Bookmark turn' ? 'Bookmark turn' : 'Remove turn bookmark';
        post({ type: 'message-actions', chatId, text, markdown, bookmark: bookmark && { id, label } });
      }}
    >
      <NativeLinkActions.Provider
        value={(title, actions) => {
          const id = offer(...actions.map((action) => ('run' in action ? action.run : undefined)));
          const items = actions.map((action) => ({
            label: action.label,
            copy: 'copy' in action ? action.copy : undefined,
          }));
          post({ type: 'link-actions', chatId, id, title, items });
        }}
      >
        {children}
      </NativeLinkActions.Provider>
    </NativeMessageActions.Provider>
  );
}
