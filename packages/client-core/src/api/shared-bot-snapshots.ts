import type { BotPermission, BotRow, BotSession, BotSessionSummary } from './shared-bot-types';

const KINDS = new Set(['direct', 'consult']);
const ROLES = new Set(['user', 'assistant', 'tool']);
const ASK_ID = /^[A-Za-z0-9_-]{1,64}$/;

function invalid(): never {
  throw new Error('The shared bot sent an unreadable response.');
}

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : invalid();
}

function text(value: unknown) {
  return typeof value === 'string' ? value : invalid();
}

function flag(value: unknown) {
  return value === undefined || typeof value === 'boolean' ? value : invalid();
}

function summary(value: unknown): BotSessionSummary {
  const item = record(value);
  const kind = text(item.kind);
  const reason = item.waitingReason;
  if (reason !== undefined && reason !== 'permission' && reason !== 'question' && reason !== 'plan') invalid();
  if (!KINDS.has(kind) || !text(item.id) || !text(item.membershipId)) invalid();
  return {
    id: item.id as string,
    membershipId: item.membershipId as string,
    kind: kind as BotSessionSummary['kind'],
    title: item.title === undefined ? undefined : text(item.title),
    running: flag(item.running),
    waiting: flag(item.waiting),
    waitingReason: reason,
    updatedAt: text(item.updatedAt),
  };
}

function row(value: unknown, index: number): BotRow {
  const item = record(value);
  const role = text(item.role);
  if (!ROLES.has(role) || typeof item.complete !== 'boolean') invalid();
  return {
    id: String(index),
    role: role as BotRow['role'],
    text: text(item.text),
    complete: item.complete,
    ...(flag(item.stopped) && { stopped: true }),
  };
}

function permission(value: unknown): BotPermission | undefined {
  if (value === undefined || value === null) return undefined;
  const item = record(value);
  const id = text(item.id);
  const toolName = text(item.toolName);
  if (!ASK_ID.test(id) || !toolName.trim()) invalid();
  return { id, toolName };
}

export function parseSessions(value: unknown): BotSessionSummary[] {
  if (!Array.isArray(value)) invalid();
  return value.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function isUnchanged(value: unknown): boolean {
  return record(value).unchanged === true;
}

export function parseSession(value: unknown): BotSession {
  const item = record(value);
  if (typeof item.running !== 'boolean' || !Array.isArray(item.rows)) invalid();
  return {
    ...summary(item),
    running: item.running,
    waiting: item.waiting === true,
    permission: permission(item.permission),
    canStop: flag(item.canStop),
    revision: text(item.revision),
    rows: item.rows.map(row),
  };
}

export function parseSent(value: unknown) {
  const id = text(record(value).id);
  return id ? { id } : invalid();
}
