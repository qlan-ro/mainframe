/**
 * Context-usage derivation for the session panel's Summary row and the
 * composer's context percent — one number, derived once.
 */
import type { ChatThreadState } from '../controller/chat-thread-state';

/**
 * Context-usage percentage. Prefers the CLI-reported usage
 * (facade `usage_update`); falls back to a token estimate only when the
 * model's context window is known — otherwise the bar would be a guess
 * against a default that may not match the real model (desktop rule).
 */
export function deriveContextPct(
  state: ChatThreadState,
  contextWindow: number | undefined,
  precision?: 'raw',
): number | null {
  const reported = state.contextUsage?.percentage;
  const tokens = state.chatConfig?.lastContextTokensInput ?? 0;
  const estimated = contextWindow != null && contextWindow > 0 ? (tokens / contextWindow) * 100 : null;
  const percent = reported ?? estimated;
  if (percent == null) return null;
  return Math.min(100, precision === 'raw' ? percent : Math.round(percent));
}
