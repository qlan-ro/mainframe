/**
 * Which sub-agent a request came from. A request carries only its tool call,
 * so the sub-agent is the top-level Agent call whose own transcript holds it.
 */
import { isBackgroundLaunch } from '@qlan-ro/mainframe-client-core/transcript/view-model/agent-call-facts';
import type {
  TranscriptMessage,
  TranscriptToolCallPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { launchedOnly } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';

export interface RequestingSubagent {
  toolCallId: string;
  name: string;
  title: string;
  /** It, or an agent it started, runs apart from the turn: the turn does not wait on the request. */
  background: boolean;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The calls whose own transcripts lead to `toolUseId`, outermost first; null when none holds it. */
function pathTo(messages: readonly TranscriptMessage[], toolUseId: string): TranscriptToolCallPart[] | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const part of messages[i]!.content) {
      if (part.type !== 'tool-call') continue;
      if (part.toolCallId === toolUseId) return [];
      const inner = pathTo(part.messages ?? [], toolUseId);
      if (inner) return [part, ...inner];
    }
  }
  return null;
}

const runsApart = (part: TranscriptToolCallPart): boolean =>
  isBackgroundLaunch({ part, messageId: '' }) || launchedOnly(part);

export function subagentOf(messages: readonly TranscriptMessage[], toolUseId: string): RequestingSubagent | null {
  const path = (toolUseId && pathTo(messages, toolUseId)) || [];
  const [agent] = path;
  if (!agent) return null;
  const args = (agent.args ?? {}) as Record<string, unknown>;
  const title = text(args.description);
  return {
    toolCallId: agent.toolCallId,
    name: text(args.subagent_type) || title || 'Sub-agent',
    title: title || text(args.subagent_type) || 'Sub-agent',
    background: path.some(runsApart),
  };
}
