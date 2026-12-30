import { getHost } from '@/lib/host';
import { useVoiceUi, voiceEngine } from './voice-session';
import type { VoiceFix, VoiceView } from './voice-view';

const PAGES = {
  billing: 'https://platform.openai.com/settings/organization/billing/overview',
  keys: 'https://platform.openai.com/api-keys',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
} as const;

export function openPage(page: keyof typeof PAGES): void {
  getHost()
    .shell.openExternal(PAGES[page])
    .catch((error: unknown) => console.warn('[voice] could not open the page', error));
}

export const FIX_LABELS: Record<VoiceFix, string> = {
  key: 'Enter key',
  billing: 'Add credit',
  microphone: 'Open System Settings',
};

export function applyFix(fix: VoiceFix): void {
  if (fix !== 'key') return openPage(fix);
  const { subject } = useVoiceUi.getState();
  if (subject) useVoiceUi.setState({ setup: { subject, reason: 'key' } });
}

export function retryVoice(retry: NonNullable<VoiceView['retry']>): void {
  void (retry === 'recording' ? voiceEngine.retryRecording() : voiceEngine.resume());
}
