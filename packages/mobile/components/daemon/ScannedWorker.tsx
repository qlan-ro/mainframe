import { router } from 'expo-router';
import { usePairLink } from '../../lib/pair-link';
import { useServersStore } from '../../store/servers';
import { AddServerSheet } from './AddServerSheet';

export function ScannedWorker() {
  const { scan, scannedHere, revision } = usePairLink();
  if (scan === undefined) return null;
  function close() {
    if (usePairLink.getState().revision !== revision) return;
    usePairLink.setState({ scan: undefined });
    if (!useServersStore.getState().servers.length) router.replace('/welcome');
  }
  return <AddServerSheet key={revision} visible scan={scan} scannedHere={scannedHere} onClose={close} />;
}
