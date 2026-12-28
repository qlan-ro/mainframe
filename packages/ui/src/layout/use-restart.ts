import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { RestartBlocked, saveRestartDrafts, watchRestart } from '@/features/chat/runtime/restart-drafts';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useAppUpdate } from '@/store/app-update';

const useWaiting = create<boolean>(() => false);
const setWaiting = (value: boolean) => useWaiting.setState(value);
useAppUpdate.subscribe(({ status }) => {
  if (status.state !== 'downloaded') setWaiting(false);
});

function useLiveWork(ready: boolean) {
  const { updates } = useHost();
  const [busy, setBusy] = useState<number | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  useEffect(() => {
    if (!ready) {
      setBusy(null);
      setUnreachable(false);
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const n = await updates.liveWork().catch(() => null);
      if (stopped) return;
      setBusy(n);
      setUnreachable(n === null);
      timer = setTimeout(() => void poll(), 1000);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ready, updates]);
  return { busy, unreachable, setBusy };
}

let restarting = false;
async function restart(expected: number, updates: ReturnType<typeof useHost>['updates']) {
  if (restarting || useAppUpdate.getState().status.state !== 'downloaded') return;
  restarting = true;
  setWaiting(false);
  document.body.inert = true;
  let undo: (() => void) | undefined;
  try {
    undo = saveRestartDrafts((files) =>
      mfToast.info('Add these files again after restarting', { description: files.join(', ') }),
    );
    await updates.install(expected);
  } catch (error) {
    if (error instanceof RestartBlocked) mfToast.error(error.message);
    else if (undo) {
      undo();
      mfToast.error('Couldn’t confirm running sessions. Check again before restarting.');
    } else {
      mfToast.error('Couldn’t check drafts. Reopen the update menu and try again.');
    }
  } finally {
    restarting = false;
    document.body.inert = false;
  }
}

function useCountdown(
  countdown: boolean,
  updates: ReturnType<typeof useHost>['updates'],
  setBusy: (n: number | null) => void,
) {
  useEffect(() => {
    if (!countdown) return;
    const changed = watchRestart();
    let cancelled = false;
    let seconds = 10;
    async function finish() {
      const current = await updates.liveWork().catch(() => null);
      if (cancelled || !useWaiting.getState()) return;
      const reason = changed();
      if (reason) {
        setWaiting(false);
        mfToast.info(reason);
        return;
      }
      if (current !== 0) setBusy(current);
      else await restart(0, updates);
    }
    const id = 'restart-mainframe';
    const show = () =>
      mfToast.info('Restarting Mainframe in ' + seconds + ' seconds', {
        id,
        duration: Infinity,
        action: { label: 'Not now', onClick: () => setWaiting(false) },
      });
    show();
    const timer = setInterval(() => {
      if (--seconds > 0) return show();
      clearInterval(timer);
      void finish();
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      mfToast.dismiss(id);
    };
  }, [countdown, updates, setBusy]);
}

export function useRestart(ready: boolean) {
  const { updates } = useHost();
  const { busy, unreachable, setBusy } = useLiveWork(ready);
  const waiting = useWaiting();
  const countdown = ready && waiting && busy === 0;
  useCountdown(countdown, updates, setBusy);
  return {
    busy,
    unreachable,
    waiting,
    setWaiting,
    now: () => {
      if (busy !== null) void restart(busy, updates);
    },
  };
}
