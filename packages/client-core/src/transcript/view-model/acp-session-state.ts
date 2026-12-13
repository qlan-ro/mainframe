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

export interface TerminalSnapshot {
  terminalId: string;
  command?: string;
  cwd?: string;
  /** Independently base64-encoded output segments in arrival order; `terminal_update.output` replaces them. */
  output: string[];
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
        this.terminals.set(update.terminalId, { ...terminal, output: [...terminal.output, update.data] });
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
    return this.terminals.get(terminalId) ?? { terminalId, output: [] };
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
  const output = update.output === undefined ? prior.output : update.output === null ? [] : [update.output.data];
  return {
    terminalId: prior.terminalId,
    command: patchField(prior.command, update.command),
    cwd: patchField(prior.cwd, update.cwd),
    output,
    exitStatus: patchField(prior.exitStatus, update.exitStatus),
    size: patchField(prior.size, update.size),
    capabilities: patchField(prior.capabilities, update.capabilities),
    meta: patchMeta(prior.meta, update._meta),
  };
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
