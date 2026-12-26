import { Alert } from 'react-native';
import type { Server } from '../../store/servers';
import { removeWorker } from '../../lib/switch-server';
import { retryAlert } from '../ui/retry-alert';

export function confirmRemoveServer(server: Server, onRemoved?: (anyLeft: boolean) => void): void {
  function remove() {
    void removeWorker(server.id).then(
      (anyLeft) => onRemoved?.(anyLeft),
      () =>
        retryAlert('Couldn’t remove worker', `${server.label}\n\nThis phone couldn’t clear the saved pairing.`, remove),
    );
  }
  Alert.alert(
    'Remove worker?',
    `${server.label}\n\nThis phone will no longer reach it. The worker keeps running, and you can pair it again later.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: remove },
    ],
  );
}
