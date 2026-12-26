import { useEffect } from 'react';
import { useRestart } from './use-restart';
import { useHost } from '@/lib/host';
import { useAppUpdate, recheckAppUpdate } from '@/store/app-update';
import { useProviderCliUpdates } from '@/store/cli-update';
import { UpdateMenu } from './UpdateMenu';

function beginDownload() {
  const status = useAppUpdate.getState().status;
  if (status.state !== 'available') return;
  useAppUpdate.setState({ status: { state: 'downloading', percent: 0 } });
  return status;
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
      restart.now();
    }
  }
  return <UpdateMenu app={app} clis={clis} restart={restart} onAppAction={action} />;
}
