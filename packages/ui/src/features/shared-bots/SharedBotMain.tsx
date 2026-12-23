import { useEffect, useRef, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { closeSharedBot, useOpenBot, type OpenBot } from './api';
import { OpenedBot } from './OpenedBot';

function Shown({ open }: { open: OpenBot }) {
  const thread = useAuiState((s) => s.threads.mainThreadId);
  const behind = useRef(thread);
  useEffect(() => {
    if (behind.current !== thread) closeSharedBot();
  }, [thread]);
  return <OpenedBot open={open} />;
}

/** The main column: a shared bot's conversation while one is open, else the session. Opening a session closes the bot. */
export function SharedBotMain({ children }: { children: ReactNode }) {
  const open = useOpenBot((s) => s.open);
  return open ? <Shown open={open} /> : children;
}
