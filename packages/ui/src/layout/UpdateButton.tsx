import { useEffect } from 'react';
import { useRestart } from './use-restart';
import { downloadAppUpdate, retryAppUpdate, useAppUpdate } from '@/store/app-update';
import { useProviderCliUpdates } from '@/store/cli-update';
import { UpdateMenu } from './UpdateMenu';

export function UpdateButton() {
  const app = useAppUpdate((s) => s.status);
  const clis = useProviderCliUpdates();
  const restart = useRestart(app.state === 'downloaded');
  useEffect(() => {
    if (app.state === 'available') void downloadAppUpdate();
  }, [app]);
  const visible = app.state !== 'not-available' && app.state !== 'checking';
  if (!visible && !clis.length) return null;
  function action() {
    if (app.state === 'error') retryAppUpdate();
    if (app.state === 'downloaded') restart.now();
  }
  return <UpdateMenu app={app} clis={clis} restart={restart} onAppAction={action} />;
}
