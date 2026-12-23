import { Alert } from 'react-native';
import type { Server } from '../../store/servers';
import { removeWorker } from '../../lib/switch-server';

/**
 * Native iOS confirmation alert for removing a paired server.
 * `removeWorker` wipes the keychain token and asks the server to stop pushing to this phone.
 */
export function confirmRemoveServer(server: Server, onRemoved?: (anyLeft: boolean) => void): void {
  Alert.alert(
    `Remove ${server.label}?`,
    'This deletes the entry and erases its token from the keychain. The worker keeps running — you can pair it again later.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void removeWorker(server.id).then(
            (anyLeft) => onRemoved?.(anyLeft),
            (error: unknown) =>
              Alert.alert(`Could not remove ${server.label}`, error instanceof Error ? error.message : undefined),
          );
        },
      },
    ],
  );
}
