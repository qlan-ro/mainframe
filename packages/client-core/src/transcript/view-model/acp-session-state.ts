/**
 * Session-scoped `session/update` state outside the transcript timeline: foreground state, usage,
 * plans, commands, configuration, session info, agent-owned terminals and announced child
 * sessions. Each snapshot is replaced on change, never mutated, so views can compare by identity.
 */
import type {
  AvailableCommand,
  Cost,
  PlanContent,
  SessionConfigOption,
  SessionState,
  SessionUpdate,
  SessionUpdateOf,
} from '@qlan-ro/mainframe-types';
import { patchField, patchMeta } from './patch';

type Meta = Record<string, unknown>;
export type SessionStateUpdate = SessionUpdateOf<'state_update'>;

export interface UsageSnapshot {
  used?: number;
  size?: number;
  cost?: Cost;
  meta?: Meta;
}

export interface SessionInfoSnapshot {
  title?: string;
  updatedAt?: string;
  meta?: Meta;
}

type TerminalUpdate = SessionUpdateOf<'terminal_update'>;
type SubagentUpdate = SessionUpdateOf<'subagent_update'>;

/** The most output kept per terminal, in decoded bytes; the oldest goes first. */
const KEPT_TERMINAL_BYTES = 64 * 1024;

export interface TerminalSnapshot {
  terminalId: string;
  command?: string;
  cwd?: string;
  /** Independently base64-encoded output segments in arrival order; `terminal_update.output` replaces them. */
  output: string[];
  /** Decoded bytes `output` holds. */
  outputBytes: number;
  exitStatus?: NonNullable<TerminalUpdate['exitStatus']>;
  size?: NonNullable<TerminalUpdate['size']>;
  capabilities?: NonNullable<TerminalUpdate['capabilities']>;
  meta?: Meta;
}

export interface SubagentSnapshot {
  sessionId: string;
  title?: string;
  description?: string;
  capabilities?: NonNullable<SubagentUpdate['capabilities']>;
  /** Unset means unconfirmed activity, which is neither idle nor cancelled. */
  state?: SessionState;
  cwd?: string;
  additionalDirectories?: string[];
  meta?: Meta;
}

export class AcpSessionState {
  state: SessionStateUpdate | null = null;
  usage: UsageSnapshot | null = null;
  info: SessionInfoSnapshot | null = null;
  availableCommands: AvailableCommand[] | null = null;
  configOptions: SessionConfigOption[] | null = null;
  readonly plans = new Map<string, PlanContent>();
  readonly terminals = new Map<string, TerminalSnapshot>();
  readonly subagents = new Map<string, SubagentSnapshot>();

  /** Applies a session-scoped update; false for anything this state does not hold. */
  apply(update: SessionUpdate): boolean {
    switch (update.sessionUpdate) {
      case 'state_update':
        this.state = update;
        return true;
      case 'usage_update':
        this.usage = patchUsage(this.usage ?? {}, update);
        return true;
      case 'session_info_update':
        this.info = patchInfo(this.info ?? {}, update);
        return true;
      case 'available_commands_update':
        this.availableCommands = update.availableCommands;
        return true;
      case 'config_option_update':
        this.configOptions = update.configOptions;
        return true;
      default:
        return this.applyKeyed(update);
    }
  }

  private applyKeyed(update: SessionUpdate): boolean {
    switch (update.sessionUpdate) {
      case 'plan_update':
        this.plans.set(update.plan.planId, update.plan);
        return true;
      case 'plan_removed':
        this.plans.delete(update.planId);
        return true;
      case 'terminal_update':
        this.terminals.set(update.terminalId, patchTerminal(this.terminal(update.terminalId), update));
        return true;
      case 'terminal_output_chunk': {
        const terminal = this.terminal(update.terminalId);
        this.terminals.set(update.terminalId, { ...terminal, ...withOutput(terminal, update.data) });
        return true;
      }
      case 'subagent_update': {
        const prior = this.subagents.get(update.sessionId) ?? { sessionId: update.sessionId };
        this.subagents.set(update.sessionId, patchSubagent(prior, update));
        return true;
      }
      default:
        return false;
    }
  }

  private terminal(terminalId: string): TerminalSnapshot {
    return this.terminals.get(terminalId) ?? { terminalId, ...NO_OUTPUT };
  }

  reset(): void {
    this.state = null;
    this.usage = null;
    this.info = null;
    this.availableCommands = null;
    this.configOptions = null;
    this.plans.clear();
    this.terminals.clear();
    this.subagents.clear();
  }
}

function patchUsage(prior: UsageSnapshot, update: SessionUpdateOf<'usage_update'>): UsageSnapshot {
  return {
    used: patchField(prior.used, update.used),
    size: patchField(prior.size, update.size),
    cost: patchField(prior.cost, update.cost),
    meta: patchMeta(prior.meta, update._meta),
  };
}

function patchInfo(prior: SessionInfoSnapshot, update: SessionUpdateOf<'session_info_update'>): SessionInfoSnapshot {
  return {
    title: patchField(prior.title, update.title),
    updatedAt: patchField(prior.updatedAt, update.updatedAt),
    meta: patchMeta(prior.meta, update._meta),
  };
}

function patchTerminal(prior: TerminalSnapshot, update: TerminalUpdate): TerminalSnapshot {
  return {
    terminalId: prior.terminalId,
    command: patchField(prior.command, update.command),
    cwd: patchField(prior.cwd, update.cwd),
    ...keptOutput(prior, update.output),
    exitStatus: patchField(prior.exitStatus, update.exitStatus),
    size: patchField(prior.size, update.size),
    capabilities: patchField(prior.capabilities, update.capabilities),
    meta: patchMeta(prior.meta, update._meta),
  };
}

type KeptOutput = Pick<TerminalSnapshot, 'output' | 'outputBytes'>;

const NO_OUTPUT: KeptOutput = { output: [], outputBytes: 0 };

/** An `output` patch: omitted keeps, `null` clears, a value replaces. */
function keptOutput(prior: KeptOutput, output: TerminalUpdate['output']): KeptOutput {
  if (output === undefined) return { output: prior.output, outputBytes: prior.outputBytes };
  return output === null ? NO_OUTPUT : withOutput(NO_OUTPUT, output.data);
}

/** `segment` appended, the oldest bytes dropped past the bound. */
function withOutput(prior: KeptOutput, segment: string): KeptOutput {
  const output = [...prior.output, segment];
  let outputBytes = prior.outputBytes + decodedSize(segment);
  while (outputBytes > KEPT_TERMINAL_BYTES) {
    const first = output[0]!;
    // Four base64 characters are three bytes, so a cut between groups still decodes.
    const cut = Math.ceil((outputBytes - KEPT_TERMINAL_BYTES) / 3) * 4;
    const rest = cut < first.length ? first.slice(cut) : '';
    outputBytes -= decodedSize(first) - decodedSize(rest);
    if (rest) output[0] = rest;
    else output.shift();
  }
  return { output, outputBytes };
}

function decodedSize(segment: string): number {
  const padding = segment.endsWith('==') ? 2 : segment.endsWith('=') ? 1 : 0;
  return Math.floor(segment.length / 4) * 3 - padding;
}

function patchSubagent(prior: SubagentSnapshot, update: SubagentUpdate): SubagentSnapshot {
  return {
    sessionId: prior.sessionId,
    title: patchField(prior.title, update.title),
    description: patchField(prior.description, update.description),
    capabilities: patchField(prior.capabilities, update.capabilities),
    state: patchField(prior.state, update.state),
    cwd: patchField(prior.cwd, update.cwd),
    additionalDirectories: patchField(prior.additionalDirectories, update.additionalDirectories),
    meta: patchMeta(prior.meta, update._meta),
  };
}
