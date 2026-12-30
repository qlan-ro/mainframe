import { CircleAlert, Hand, Mic, MicOff, Pause, Volume2, type LucideIcon } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { VoicePhase } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import type { VoiceTone } from '../../lib/voice/voice-view';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Spin } from '../ui/spin';

const ICONS: Partial<Record<VoicePhase, LucideIcon>> = {
  speaking: Volume2,
  muted: MicOff,
  paused: Pause,
  'needs-you': Hand,
};

export function VoiceStateIcon({ phase, tone }: { phase: VoicePhase; tone: VoiceTone }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const color = { live: t.accent, warning: t.amber, fail: t.red, muted: t.text3 }[tone];
  if (phase === 'connecting' || phase === 'working') return <Spin size={16} color={color} />;
  const Icon = tone === 'fail' ? CircleAlert : (ICONS[phase] ?? Mic);
  return <Icon size={16} color={color} />;
}
