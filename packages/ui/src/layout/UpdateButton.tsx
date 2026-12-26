import { useEffect } from 'react';
import { create } from 'zustand';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useAppUpdate, recheckAppUpdate } from '@/store/app-update';
import { useProviderCliUpdates } from '@/store/cli-update';
import { UpdateMenu } from './UpdateMenu';

function beginDownload() {
  const status = useAppUpdate.getState().status;
  if (status.state !== 'available') return;
  useAppUpdate.setState({ status: { state: 'downloading', percent: 0 } });
  return status;
}

function localSessions({ workers }: ReturnType<typeof useWorkerSessions.getState>) {
  const local = workers.local;
  if (!local?.online) return null;
  return local.items.filter(
    ({ custom }) => custom.isRunning || custom.displayStatus === 'working' || custom.displayStatus === 'waiting',
  ).length;
}

const useWaiting = create<boolean>(() => false);
const setWaiting = (value: boolean) => useWaiting.setState(value);
useAppUpdate.subscribe(({ status }) => {
  if (status.state !== 'downloaded') setWaiting(false);
});

function useRestart(ready: boolean) {
  const { updates } = useHost();
  const busy = useWorkerSessions(localSessions);
  const waiting = useWaiting();
  const countdown = ready && waiting && busy === 0;
  useEffect(() => {
    if (!countdown) return;
    let seconds = 10;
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
      if (!useWaiting.getState()) return;
      setWaiting(false);
      if (localSessions(useWorkerSessions.getState()) === 0 && useAppUpdate.getState().status.state === 'downloaded')
        updates.install();
    }, 1000);
    return () => {
      clearInterval(timer);
      mfToast.dismiss(id);
    };
  }, [countdown, updates]);
  return { busy, waiting, setWaiting };
}

function downloadFailed() {
  if (useAppUpdate.getState().status.state === 'downloading')
    useAppUpdate.setState({ status: { state: 'error', message: 'Download failed' } });
}

export function UpdateButton() {
  const { updates } = useHost();
  const app = useAppUpdate((s) => s.status);
  const clis = useProviderCliUpdates();
  const restart = useRestart(app.state === 'downloaded');
  useEffect(() => {
    if (app.state !== 'available' || !beginDownload()) return;
    void Promise.resolve(updates.download()).catch(downloadFailed);
  }, [app, updates]);
  const visible = app.state !== 'not-available' && app.state !== 'checking';
  if (!visible && !clis.length) return null;
  function action() {
    if (app.state === 'error') recheckAppUpdate();
    if (app.state === 'available' && beginDownload()) void updates.download().catch(downloadFailed);
    if (app.state === 'downloaded') {
      restart.setWaiting(false);
      updates.install();
    }
  }
  return <UpdateMenu app={app} clis={clis} restart={restart} onAppAction={action} />;
}
