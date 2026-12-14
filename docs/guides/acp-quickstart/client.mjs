// A plain ACP v2 client for a Mainframe daemon, run step by step. See ../acp-quickstart.md.

import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { Answers } from './answers.mjs';
import { Connection, RpcError } from './connection.mjs';

const USAGE =
  'usage: node client.mjs --url ws://127.0.0.1:31415/acp/<profile> --cwd <registered project root> ' +
  '[--prompt <text>] [--title <text>] [--delete-session]';
const DEFAULT_PROMPT = 'Say hello in one short sentence. Do not use any tools.';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

function readOptions(argv, env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      url: { type: 'string' },
      cwd: { type: 'string' },
      prompt: { type: 'string', default: DEFAULT_PROMPT },
      title: { type: 'string', default: 'ACP quickstart' },
      'delete-session': { type: 'boolean', default: false },
    },
  });
  if (!values.url || !values.cwd) throw new Error(USAGE);
  if (!isAbsolute(values.cwd)) throw new Error('--cwd must be an absolute path');
  const url = new URL(values.url);
  if (!['ws:', 'wss:'].includes(url.protocol) || !/^\/acp\/[^/]+$/.test(url.pathname)) {
    throw new Error('--url must look like ws://<host>:<port>/acp/<profile>');
  }
  if (url.searchParams.has('token')) throw new Error('Put the device token in MAINFRAME_ACP_TOKEN, not in --url');
  const token = env.MAINFRAME_ACP_TOKEN;
  if (token && url.protocol === 'ws:' && !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error('Send a device token only over wss:// or to loopback');
  }
  const shown = url.toString();
  if (token) url.searchParams.set('token', token);
  return { ...values, url: url.toString(), shown, deleteSession: values['delete-session'] };
}

const textOf = (blocks) =>
  blocks
    .filter((b) => b?.type === 'text')
    .map((b) => b.text)
    .join('');
const DECLINE = { outcome: { outcome: 'cancelled' } };

/** Shows one permission request and returns the user's choice. Nothing is ever approved without one. */
async function askPermission(answers, params, signal) {
  const options = (params.options ?? []).filter((o) => typeof o?.optionId === 'string' && typeof o.name === 'string');
  if (signal.aborted) return DECLINE;
  console.log(`\n[permission] ${params.title}`);
  if (params.description) console.log(params.description);
  options.forEach((option, i) => console.log(`  ${i + 1}. ${option.name} (${option.kind})`));
  process.stdout.write(`Choose 1-${options.length}, or press Enter to decline: `);
  const line = await answers.line(signal);
  const chosen = line ? options[Number(line) - 1] : undefined;
  if (!chosen) {
    console.log(signal.aborted ? '\n[permission] withdrawn by the agent' : '\n[permission] declined, no option chosen');
    return DECLINE;
  }
  console.log(`[permission] selected: ${chosen.name}`);
  return { outcome: { outcome: 'selected', optionId: chosen.optionId } };
}

/** What this client knows about its one session, kept from `session/update`. */
class SessionView {
  constructor(id, setup) {
    this.id = id;
    this.commands = setup.availableCommands ?? [];
    this.config = setup.configOptions ?? [];
    this.texts = new Map();
    this.tools = new Map();
    this.turn = null;
    this.replay = null;
    this.cancel = null;
  }

  watchTurn() {
    return new Promise((resolve) => (this.turn = { busy: false, resolve }));
  }

  apply({ sessionId, update }) {
    if (sessionId !== this.id) return;
    if (this.replay && !this.replay.complete) return this.#count(update.sessionUpdate);
    const kind = update.sessionUpdate;
    if (kind === 'agent_message' && Array.isArray(update.content)) {
      if (update.content.length === 0 && update._meta === null) this.texts.delete(update.messageId);
      else this.texts.set(update.messageId, textOf(update.content));
    } else if (kind === 'agent_message_chunk' && update.content?.type === 'text') {
      this.texts.set(update.messageId, (this.texts.get(update.messageId) ?? '') + update.content.text);
    } else if (kind === 'tool_call_update' && (update.title || update.status)) {
      if (update.title) this.tools.set(update.toolCallId, update.title);
      console.log(`[tool] ${this.tools.get(update.toolCallId) ?? update.toolCallId} ${update.status ?? ''}`);
    } else if (kind === 'state_update') this.#state(update);
    else if (kind === 'session_info_update' && 'title' in update) console.log(`[title] now "${update.title}"`);
    else if (kind === 'available_commands_update') this.commands = update.availableCommands;
    else if (kind === 'config_option_update') this.config = update.configOptions;
    else if (kind === 'notice') console.log(`[notice] ${update.severity}: ${update.title}`);
  }

  #count(kind) {
    if (kind === 'replay_complete') this.replay.complete = true;
    else this.replay.counts.set(kind, (this.replay.counts.get(kind) ?? 0) + 1);
  }

  /** Any `idle` after work started ends the turn, whatever its stop reason. Unknown states count as busy. */
  #state({ state, stopReason }) {
    console.log(`[state] ${state}${stopReason ? ` (${stopReason})` : ''}`);
    if (!this.turn) return;
    if (state !== 'idle') this.turn.busy = true;
    else if (this.turn.busy) {
      const { resolve } = this.turn;
      this.turn = null;
      resolve(stopReason ?? 'unknown');
    }
  }
}

function describeSetup(view) {
  console.log(`[commands] ${view.commands.map((c) => `/${c.name}`).join(' ') || '(none yet)'}`);
  for (const o of view.config) console.log(`[config] ${o.configId} (${o.category ?? 'other'}) = ${o.currentValue}`);
}

/** Mainframe-specific: `mode` = `default` makes the agent ask before it edits files or runs commands. */
async function requireAskingMode(conn, view) {
  const mode = view.config.find((o) => o.configId === 'mode');
  if (!mode) {
    console.log('[config] no "mode" option: the agent\'s own permission policy applies');
    return;
  }
  if (mode.currentValue === 'default') return;
  const params = { sessionId: view.id, configId: 'mode', type: 'id', value: 'default' };
  view.config = (await conn.request('session/set_config_option', params)).configOptions;
  console.log(`[config] mode ${mode.currentValue} -> default, so the agent asks before acting`);
}

async function runPrompt(conn, view, text) {
  const ended = view.watchTurn();
  view.cancel = () => conn.notify('session/cancel', { sessionId: view.id });
  const params = { sessionId: view.id, idempotencyKey: randomUUID(), prompt: [{ type: 'text', text }] };
  try {
    const { messageId } = await conn.request('session/prompt', params, 0);
    console.log(`[prompt] inserted as ${messageId}`);
  } catch (error) {
    view.turn = view.cancel = null;
    if (!(error instanceof RpcError)) throw error;
    console.log(`[prompt] not inserted (${error.message}). Your text, kept as a draft: ${text}`);
    return;
  }
  const stopReason = await Promise.race([ended, conn.closed.then(() => null)]);
  view.cancel = null;
  if (stopReason === null) throw new Error('The connection closed before the turn ended');
  for (const reply of view.texts.values()) console.log(`Agent: ${reply}`);
  view.texts.clear();
  console.log(`[turn] ended: ${stopReason}`);
}

async function findListed(conn, sessionId, cwd) {
  let cursor;
  for (let page = 0; page < 20; page += 1) {
    const { sessions, nextCursor } = await conn.request('session/list', { cwd, ...(cursor ? { cursor } : {}) });
    const entry = sessions.find((s) => s.sessionId === sessionId);
    if (entry || !nextCursor) return entry;
    cursor = nextCursor;
  }
}

async function replayHistory(conn, view, cwd) {
  view.replay = { complete: false, counts: new Map() };
  const params = { sessionId: view.id, cwd, replayFrom: { type: 'start' } };
  const setup = await conn.request('session/resume', params);
  const { complete, counts } = view.replay;
  view.replay = null;
  view.commands = setup.availableCommands ?? view.commands;
  view.config = setup.configOptions ?? view.config;
  const replayed = [...counts].map(([kind, n]) => `${n} ${kind}`).join(', ') || 'nothing';
  console.log(`[resume] replayed ${replayed}; replay_complete ${complete ? 'came before the reply' : 'MISSING'}`);
}

/** Deletes only the session this run created, and only when asked to. */
async function finish(conn, view, cwd, remove) {
  if (!remove) {
    await conn.request('session/close', { sessionId: view.id });
    console.log(`[close] ${view.id} stays in Mainframe. Pass --delete-session to remove it.`);
    return;
  }
  try {
    await conn.request('session/delete', { sessionId: view.id });
  } catch (error) {
    if (error.code !== -32002) throw error;
  }
  const listed = await findListed(conn, view.id, cwd);
  console.log(`[delete] ${view.id} deleted (soft); listed afterwards: ${listed ? 'yes' : 'no'}`);
}

async function walkthrough(conn, options, capabilities) {
  const created = await conn.request('session/new', { cwd: options.cwd });
  const view = new SessionView(created.sessionId, created);
  conn.onUpdate = (params) => view.apply(params);
  process.on('SIGINT', () => interrupt(view));
  console.log(`[session] created ${view.id}`);
  describeSetup(view);
  await requireAskingMode(conn, view);
  await runPrompt(conn, view, options.prompt);
  const entry = await findListed(conn, view.id, options.cwd);
  console.log(
    `[list] ${entry ? `found, cwd ${entry.cwd}, title ${JSON.stringify(entry.title ?? null)}` : 'not listed'}`,
  );
  if (capabilities.title) {
    const { title } = await conn.request('session/set_title', { sessionId: view.id, title: options.title });
    console.log(`[title] saved as "${title}"`);
  }
  await conn.request('session/close', { sessionId: view.id });
  console.log('[close] closed; prompts for it are refused until it is resumed');
  await replayHistory(conn, view, entry?.cwd ?? options.cwd);
  await finish(conn, view, options.cwd, options.deleteSession && Boolean(capabilities.delete));
}

function interrupt(view) {
  if (!view.cancel) process.exit(130);
  const cancel = view.cancel;
  view.cancel = null;
  cancel();
  console.log('\n[cancel] sent session/cancel. Press Ctrl-C again to quit.');
}

async function main() {
  const options = readOptions(process.argv.slice(2), process.env);
  console.log(`[connect] ${options.shown}`);
  const conn = await Connection.open(options.url);
  const answers = new Answers();
  const withdrawn = new Map();
  conn.onCancelRequest = (requestId) => withdrawn.get(requestId)?.abort();
  conn.onRequest = async (method, params, id) => {
    if (method !== 'session/request_permission') throw new RpcError({ code: -32601, message: 'Method not found' });
    const controller = new AbortController();
    withdrawn.set(id, controller);
    return answers.serial(() => askPermission(answers, params, controller.signal)).finally(() => withdrawn.delete(id));
  };
  try {
    const init = await conn.request('initialize', {
      protocolVersion: 2,
      info: { name: 'acp-quickstart', version: '1.0.0' },
    });
    if (init.protocolVersion !== 2 || !init.capabilities?.session)
      throw new Error('The agent does not offer ACP v2 sessions');
    console.log(`[initialize] ${init.info.name} ${init.info.version}`);
    await walkthrough(conn, options, init.capabilities.session);
  } finally {
    answers.close();
    await conn.close();
  }
}

main().then(
  () => process.exit(0),
  (error) => (console.error(`error: ${error.message}`), process.exit(1)),
);
