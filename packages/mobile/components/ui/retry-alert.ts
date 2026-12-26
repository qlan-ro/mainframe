import { Alert } from 'react-native';

export function retryAlert(title: string, reason: string, retry: () => void) {
  Alert.alert(title, reason, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Try again', onPress: retry },
  ]);
}
