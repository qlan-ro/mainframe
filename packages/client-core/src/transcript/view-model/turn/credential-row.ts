/** The rows of requests with a stored credential: which address was asked with which key, and what it said. Pure. */
import { resolveResultText } from '../../tools/shared/result';
import type { ToolPart, ToolStatus } from './types';
import { displayText, record } from './values';

const CREDENTIAL_REQUEST_TOOL = 'mcp__mainframe__credential_request';
export const ENV_KEY_TOOL = 'mcp__mainframe__env_key_request';

/** The service knows the key no more (401), or doesn't let it do this (403). */
const REFUSED: readonly unknown[] = [401, 403];

function answerOf(part: ToolPart): Record<string, unknown> | undefined {
  if (part.toolName !== CREDENTIAL_REQUEST_TOOL || part.isError || part.result === undefined) return undefined;
  try {
    return record(JSON.parse(resolveResultText(part.result).text));
  } catch {
    /* expected: a long answer is cut */
    return undefined;
  }
}

function askedHost(part: ToolPart): string {
  try {
    return new URL(displayText(record(part.args)?.url)).host;
  } catch {
    return 'a service';
  }
}

/** The answer came, so the call worked. The service still said no. */
export const credentialStatus = (part: ToolPart): ToolStatus | undefined =>
  REFUSED.includes(answerOf(part)?.httpStatus) ? 'failed' : undefined;

function receiptOf(part: ToolPart, status: ToolStatus): string | undefined {
  if (status === 'stopped') return 'stopped';
  if (status === 'unknown') return 'no result';
  const answer = answerOf(part);
  if (!answer) return status === 'failed' ? 'not sent' : undefined;
  if (answer.status === 'waiting_for_approval') return 'waiting for you';
  const code = Number(answer.httpStatus);
  if (REFUSED.includes(code)) return `refused, ${code}`;
  return code >= 400 ? `answered with an error, ${code}` : 'answered';
}

export function credentialWords(
  part: ToolPart,
  status: ToolStatus,
): { verb: string; target: string; receipt?: string } | undefined {
  if (part.toolName === ENV_KEY_TOOL) {
    const asking = status === 'running' || status === 'awaiting-approval';
    const name = displayText(record(part.args)?.name) || 'a key';
    return { verb: asking ? 'Asking for' : status === 'failed' ? 'Failed to ask for' : 'Asked for', target: name };
  }
  if (part.toolName !== CREDENTIAL_REQUEST_TOOL) return undefined;
  const open = status === 'running' || status === 'awaiting-approval';
  return {
    verb: open ? 'Asking' : 'Asked',
    target: `${askedHost(part)} with “${displayText(record(part.args)?.credential)}”`,
    receipt: open ? undefined : receiptOf(part, status),
  };
}

export interface RefusedKey {
  readonly callId: string;
  readonly name: string;
  readonly host: string;
  /** When the service said so, epoch milliseconds. */
  readonly at?: number;
}

/** The key a call shows to be refused, `null` when the call shows that it works, undefined when it shows neither. */
export function refusedKey(part: ToolPart): RefusedKey | null | undefined {
  const status = answerOf(part)?.httpStatus;
  if (typeof status !== 'number') return undefined;
  const name = displayText(record(part.args)?.credential);
  if (status !== 401 || !name) return null;
  return { callId: part.toolCallId, name, host: askedHost(part), at: part.timing?.completedAt };
}
