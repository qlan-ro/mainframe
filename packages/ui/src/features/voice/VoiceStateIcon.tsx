import { CircleAlertIcon, HandIcon, MicIcon, MicOffIcon, PauseIcon, Volume2Icon, type LucideIcon } from 'lucide-react';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { VoiceLines } from './VoiceLines';
import type { VoiceTone } from './voice-view';

const ICONS: Partial<Record<VoicePhase, LucideIcon>> = {
  speaking: Volume2Icon,
  muted: MicOffIcon,
  paused: PauseIcon,
  'needs-you': HandIcon,
};

const TONES: Record<VoiceTone, string> = {
  live: 'text-live',
  warning: 'text-warning',
  fail: 'text-fail',
  muted: 'text-muted-foreground',
};

export function VoiceStateIcon({ snapshot, tone }: { snapshot: VoiceSnapshot; tone: VoiceTone }) {
  const { phase, microphoneOn } = snapshot;
  const className = cn('size-4 shrink-0', TONES[tone]);
  if (microphoneOn) return <VoiceLines className={className} />;
  if (phase === 'connecting' || phase === 'working') {
    return <Spinner role={undefined} aria-label={undefined} aria-hidden className={className} />;
  }
  const Icon = tone === 'fail' ? CircleAlertIcon : (ICONS[phase] ?? MicIcon);
  return <Icon aria-hidden className={className} />;
}
