import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Linking, Share } from 'react-native';
import { showToast } from '../store/toast';

/**
 * Copies `text` and confirms it with a haptic tick plus a toast. Pass `null` for
 * `label` when the caller already shows inline feedback of its own.
 */
export async function copyText(text: string, label: string | null = 'Copied'): Promise<void> {
  try {
    await Clipboard.setStringAsync(text);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {
      /* expected — haptics are unavailable on the simulator and in Expo Go */
    });
    if (label) showToast(label);
  } catch (err) {
    console.warn('[copy] clipboard write failed', err);
    showToast('Could not copy');
  }
}

const OPENABLE_SCHEME = /^(https?|mailto|tel):/i;

/**
 * Opens a markdown link. Agents emit bare `file:` and app-scheme paths the phone
 * cannot resolve, so anything but a web/contact scheme is copied instead of
 * failing silently in the OS handler.
 */
export async function openLink(href: string): Promise<void> {
  if (!OPENABLE_SCHEME.test(href)) {
    await copyText(href, 'Link copied');
    return;
  }
  try {
    await Linking.openURL(href);
  } catch (err) {
    console.warn('[copy] openURL failed', href, err);
    showToast('Could not open link');
  }
}

export async function shareText(text: string): Promise<void> {
  try {
    await Share.share({ message: text });
  } catch (err) {
    console.warn('[copy] share failed', err);
  }
}
