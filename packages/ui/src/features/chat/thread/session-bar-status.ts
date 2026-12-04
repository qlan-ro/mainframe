import type { ChatThreadState } from '../controller/chat-thread-state';

export function deriveContextPct(state: ChatThreadState, precision?: 'raw'): number | null {
  const reported = state.contextUsage;
  const chat = state.chatConfig;
  const window = chat?.lastContextMaxTokens ?? 0;
  const tokens = chat?.lastContextTokensInput;
  const estimated = window > 0 && tokens != null ? (tokens / window) * 100 : null;
  const percent = reported && reported.maxTokens > 0 ? reported.percentage : estimated;
  if (percent == null) return null;
  return Math.min(100, precision === 'raw' ? percent : Math.round(percent));
}
