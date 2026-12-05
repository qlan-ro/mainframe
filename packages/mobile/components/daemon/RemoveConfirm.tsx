import { Alert } from 'react-native';
import { useServersStore, type Server } from '../../store/servers';

/**
 * Native iOS confirmation alert for removing a paired server.
 * Plumbing's `removeServer` already wipes the keychain token; the server itself keeps running.
 */
export function confirmRemoveServer(server: Server, onRemoved?: () => void): void {
  Alert.alert(
    `Remove ${server.label}?`,
    'This deletes the entry and erases its token from the keychain. The server keeps running — you can pair it again later.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          useServersStore.getState().removeServer(server.id);
          onRemoved?.();
        },
      },
    ],
  );
}
