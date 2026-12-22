import { Alert } from 'react-native';
import type { Server } from '../../store/servers';
import { removePairedServer } from '../../lib/auth';

/**
 * Native iOS confirmation alert for removing a paired server.
 * `removePairedServer` wipes the keychain token and asks the server to stop pushing to this phone.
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
          void removePairedServer(server.id).then(() => onRemoved?.());
        },
      },
    ],
  );
}
