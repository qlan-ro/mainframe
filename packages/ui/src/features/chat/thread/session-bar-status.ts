import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export function deriveContextPct(state: ChatThreadState, precision?: 'raw'): number | null {
  const percent = state.contextUsage?.percentage;
  if (percent == null) return null;
  return Math.min(100, precision === 'raw' ? percent : Math.round(percent));
}
