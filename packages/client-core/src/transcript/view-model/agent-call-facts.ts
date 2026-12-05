import { isErrorResult } from '../tools/shared/result';
import { resumedAgentId, subagentFact } from './subagent-facts';
import { toolCallIdsOf, type SubagentCall } from './find-subagent-call';

/** What the transcript says of a call, as it stands. */
export interface AgentCallFacts {
  /** A request of it, or of anything it started, waits for the viewer. */
  readonly pending: boolean;
  /** It has no result, and nothing says it ended. */
  readonly open: boolean;
  readonly failed: boolean;
  readonly cancelled: boolean;
  readonly historical?: ReturnType<typeof subagentFact>;
}

/** Also before the result arrives. */
export const isFailed = ({ part }: SubagentCall) => isErrorResult(part.result, part.isError);

export const isBackgroundLaunch = ({ part }: SubagentCall): boolean =>
  (part.args as Record<string, unknown>)['run_in_background'] === true;

const lifecycleOf = ({ part }: SubagentCall) =>
  (part.providerMetadata?.mainframe as { acpStatus?: string } | undefined)?.acpStatus;

/** A request waits for the viewer, or the call's own steps hold one. */
function isPending({ part }: SubagentCall, pending: ReadonlySet<string>): boolean {
  return pending.size > 0 && [part.toolCallId, ...toolCallIdsOf(part.messages ?? [])].some((id) => pending.has(id));
}

export function callFacts(call: SubagentCall, pending: ReadonlySet<string>): AgentCallFacts {
  const lifecycle = lifecycleOf(call) ?? '';
  const historical = subagentFact(call.part);
  const failed = historical ? historical.status === 'failed' : isFailed(call);
  const resumed = resumedAgentId(call.part.result);
  const settled = failed || ['completed', 'failed', 'cancelled'].includes(lifecycle);
  return {
    pending: isPending(call, pending),
    open: historical === undefined && (Boolean(resumed) || (call.part.result === undefined && !settled)),
    failed,
    cancelled: historical ? historical.status === 'stopped' : lifecycle === 'cancelled',
    ...(historical && { historical }),
  };
}
