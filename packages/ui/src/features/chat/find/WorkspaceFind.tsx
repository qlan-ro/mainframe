import { useRef, useState } from 'react';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { createFindStore, FindContext } from './find-in-chat-store';
import { FindBar } from './FindBar';
import { DaemonFind } from './DaemonFind';

export function WorkspaceFind() {
  const [store] = useState(createFindStore);
  const ref = useRef<HTMLDivElement>(null);
  const open = store((s) => s.isOpen);
  useShortcutAction(
    'chat.find',
    () => {
      store.getState().open();
      ref.current?.querySelector('input')?.focus();
    },
    () => Boolean(ref.current?.parentElement?.contains(document.activeElement)),
  );
  return (
    <FindContext.Provider value={store}>
      <div ref={ref}>
        <FindBar />
        {open && <DaemonFind />}
      </div>
    </FindContext.Provider>
  );
}
