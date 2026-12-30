/** After a restart: one notice with every session it cut off, and one button that continues them all. */
import { useEffect, useMemo, useState } from 'react';
import {
  restartedSessions,
  type RestartedSession,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { XIcon } from 'lucide-react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { continueChat } from '@/lib/api/chats';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { guardedStorage } from '@/lib/guarded-storage';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';

const TOAST_ID = 'mf-restart-notice';

/** The restart of each computer whose notice was closed or answered. */
const useSettledRestart = create<Record<string, number>>()(
  persist(() => ({}), { name: 'mf:settled-restart', storage: guardedStorage() }),
);

function Body({ port, sessions, settle }: { port: number; sessions: RestartedSession[]; settle: () => void }) {
  const [sending, setSending] = useState(false);
  const continueAll = async () => {
    setSending(true);
    const answers = await Promise.allSettled(sessions.map(({ id }) => continueChat(port, id)));
    const failed = answers.filter(({ status }) => status === 'rejected').length;
    settle();
    if (failed)
      mfToast.error(failed === 1 ? 'One session couldn’t continue' : `${failed} sessions couldn’t continue`, {
        description: failed === 1 ? 'Open it to see why.' : 'Open them to see why.',
      });
  };
  return (
    <div data-testid="restart-notice" className="flex flex-col gap-2">
      <ul aria-label="Stopped sessions" className="-mx-1 max-h-[32vh] overflow-auto">
        {sessions.map(({ id, title }) => (
          <li key={id}>
            <button
              type="button"
              data-testid={`restart-notice-open-${id}`}
              onClick={() => openSessionById(id)}
              className="flex w-full rounded-md p-1 text-start text-popover-foreground hover:bg-sidebar-accent focus-visible:focus-line-inset"
            >
              <FadeLabel>{title}</FadeLabel>
            </button>
          </li>
        ))}
      </ul>
      <div data-request-actions="" className="flex justify-end">
        <button
          type="button"
          data-button=""
          data-testid="restart-notice-continue"
          disabled={sending}
          className="disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => void continueAll()}
        >
          {sending ? 'Continuing…' : sessions.length === 1 ? 'Continue' : 'Continue all'}
        </button>
      </div>
    </div>
  );
}

function Title({ count, close }: { count: number; close: () => void }) {
  return (
    <div className="flex items-start gap-1">
      <span className="min-w-0 flex-1">
        Mainframe restarted and stopped {count === 1 ? 'a session' : `${count} sessions`}
      </span>
      <Hint label="Close">
        <button
          type="button"
          data-testid="restart-notice-close"
          aria-label="Close"
          className="shrink-0 rounded-full p-1 hover:bg-sidebar-accent focus-visible:focus-line"
          onClick={close}
        >
          <XIcon aria-hidden className="size-3.5" />
        </button>
      </Hint>
    </div>
  );
}

export function RestartNotice({ port, items }: { port: number; items: SessionItem[] }) {
  // Switching computers mounts this anew.
  const computer = getActiveDaemon().id;
  const settledAt = useSettledRestart((s) => s[computer] ?? 0);
  const found = restartedSessions(items, settledAt);
  // The list changes with every message of any session; the notice only when its own rows do.
  const key = JSON.stringify(found);
  const { at, sessions } = useMemo(() => JSON.parse(key) as typeof found, [key]);
  useEffect(() => {
    if (!sessions.length) return mfToast.dismiss(TOAST_ID);
    const settle = () => useSettledRestart.setState({ [computer]: at });
    mfToast.request({
      id: TOAST_ID,
      tone: 'info',
      title: <Title count={sessions.length} close={settle} />,
      body: <Body port={port} sessions={sessions} settle={settle} />,
    });
  }, [at, sessions, port, computer]);
  useEffect(() => () => mfToast.dismiss(TOAST_ID), []);
  return null;
}
