import { useRef, useState } from 'react';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { createFindStore, FindContext } from './find-in-chat-store';
import { FindBar } from './FindBar';
import { DaemonFind } from './DaemonFind';

export function WorkspaceFind() {
  const [useFind] = useState(createFindStore);
  const ref = useRef<HTMLDivElement>(null);
  const open = useFind((s) => s.isOpen);
  useShortcutAction(
    'chat.find',
    () => {
      useFind.getState().open();
      ref.current?.querySelector('input')?.focus();
    },
    () => Boolean(ref.current?.parentElement?.contains(document.activeElement)),
  );
  return (
    <FindContext.Provider value={useFind}>
      <div ref={ref}>
        <FindBar />
        {open && <DaemonFind />}
      </div>
    </FindContext.Provider>
  );
}
