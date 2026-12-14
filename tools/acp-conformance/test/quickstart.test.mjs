// Runs the external quickstart client (docs/guides/acp-quickstart/client.mjs)
// as a user would, against the self-test mock agent, with fictional data.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { HARNESS_ROOT } from '../lib/pin.mjs';
import { ProtocolSchema } from '../lib/protocol.mjs';
import { MockConnection } from './support/mock-agent.mjs';
import { FLOWS } from './support/mock-flows.mjs';
import { COMMANDS, configOptions, MockStore, REPLY } from './support/mock-store.mjs';
import { startWsServer } from './support/ws-server.mjs';

const CLIENT = join(HARNESS_ROOT, '..', '..', 'docs', 'guides', 'acp-quickstart', 'client.mjs');
const PROFILE = 'mock-cli';
const CWD = '/fixture/acp-quickstart/registered-project';
const FICTIONAL_TOKEN = 'quickstart-fixture-token-not-a-secret';
const ALLOW_ONCE = { outcome: { outcome: 'selected', optionId: 'allow-once' } };
const DECLINED = { outcome: { outcome: 'cancelled' } };
const protocol = ProtocolSchema.pinned();

/** Mainframe's `mode` option, which the mock lacks: the client must switch it to `default` before prompting. */
const withMode = (config) => [
  ...configOptions(config),
  {
    configId: 'mode',
    name: 'Permissions',
    category: 'mode',
    type: 'select',
    currentValue: config.mode,
    options: [
      { value: 'default', name: 'Interactive' },
      { value: 'yolo', name: 'Unattended' },
    ],
  },
];

/** The mock agent of `group`, with a `mode` option that starts unattended, recording what the client did. */
async function startTarget(group, effectiveMode = 'default') {
  const store = new MockStore({ flow: FLOWS[group] });
  store.projects.add(CWD);
  const existing = store.create(CWD);
  const seen = { answers: [], promptModes: [], frames: [], asked: new Map() };
  const answer = store.gates.answer.bind(store.gates);
  store.gates.answer = (viewer, id, result) => (seen.answers.push(result), answer(viewer, id, result));
  const create = store.create.bind(store);
  store.create = (cwd) => Object.assign(create(cwd), { config: { model: 'fixture-small', fast: false, mode: 'yolo' } });
  const server = await startWsServer({
    profile: PROFILE,
    onConnection: (conn) => patch(new MockConnection(conn, store), seen, effectiveMode),
  });
  const url = `ws://127.0.0.1:${server.port}/acp/${PROFILE}`;
  return { store, existing, seen, url, close: () => server.close() };
}

function patch(mock, seen, effectiveMode) {
  const { handlers, store } = mock;
  const [receive, send] = [mock.receive.bind(mock), mock.send.bind(mock)];
  mock.receive = (text) => (seen.frames.push(JSON.parse(text)), receive(text));
  mock.send = (message) => (
    message.method && 'id' in message && seen.asked.set(message.id, message.method),
    send(message)
  );
  mock.setup = (session) => ({ configOptions: withMode(session.config), availableCommands: COMMANDS });
  const setConfig = handlers['session/set_config_option'];
  handlers['session/set_config_option'] = (params, respond, reject) => {
    if (params.configId !== 'mode') return setConfig(params, respond, reject);
    const session = store.live(params.sessionId);
    if (!session || !['default', 'yolo'].includes(params.value)) return reject(-32602, 'Invalid value');
    session.config.mode = effectiveMode;
    return respond({ configOptions: withMode(session.config) });
  };
  const prompt = handlers['session/prompt'];
  handlers['session/prompt'] = (params, respond, reject) => {
    seen.promptModes.push(store.live(params.sessionId)?.config.mode);
    return prompt(params, respond, reject);
  };
  return mock;
}

/** Schema violations in the frames the client sent: requests and notifications by method, answers by what they answer. */
function clientFrameViolations({ frames, asked }) {
  return frames.flatMap((frame) => {
    if (frame.jsonrpc !== '2.0') return [`not JSON-RPC 2.0: ${JSON.stringify(frame)}`];
    if ('method' in frame) {
      const side = frame.method.startsWith('$/') ? 'protocol' : 'agent';
      const shape = protocol.shape(side, frame.method, 'id' in frame ? 'request' : 'notification');
      if (!shape) return [`${frame.method} is not a standard method`];
      return protocol.check(shape, frame.params ?? {}).map((error) => `${frame.method} ${error}`);
    }
    if ('error' in frame) return protocol.check('Error', frame.error).map((error) => `error ${error}`);
    const method = asked.get(frame.id);
    return protocol.check(protocol.shape('client', method, 'result'), frame.result).map((e) => `${method} result ${e}`);
  });
}

const RUN_DEADLINE_MS = 15_000;
const children = new Set();

/**
 * Starts the client; `output()` is everything printed so far. `waitFor(text)` resolves once it appears or the
 * client exits. A client still running at the deadline is killed, so a hang fails instead of stalling the suite.
 */
function runClient(args, env = {}) {
  const child = spawn(process.execPath, [CLIENT, ...args], {
    env: { PATH: process.env.PATH, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  children.add(child);
  const deadline = setTimeout(() => child.kill('SIGKILL'), RUN_DEADLINE_MS);
  let output = '';
  let watchers = [];
  const collect = (chunk) => {
    output += chunk;
    const ready = watchers.filter((w) => output.includes(w.text));
    watchers = watchers.filter((w) => !ready.includes(w));
    ready.forEach((w) => w.resolve());
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const exited = new Promise((resolve) =>
    child.on('exit', (code) => {
      clearTimeout(deadline);
      children.delete(child);
      watchers.splice(0).forEach((w) => w.resolve());
      resolve(code);
    }),
  );
  const waitFor = (text) =>
    output.includes(text) ? Promise.resolve() : new Promise((resolve) => watchers.push({ text, resolve }));
  return { child, exited, waitFor, output: () => output };
}

const QUESTION = 'or press Enter to decline';
let target;
afterEach(async () => {
  children.forEach((child) => child.kill('SIGKILL'));
  await target?.close();
});

describe('the ACP quickstart client', () => {
  test('runs the standard flow, asks before acting and deletes only the session it created', async () => {
    target = await startTarget('permission');
    const run = runClient(['--url', target.url, '--cwd', CWD, '--title', '  Quickstart   demo ', '--delete-session'], {
      MAINFRAME_ACP_TOKEN: FICTIONAL_TOKEN,
    });
    await run.waitFor(QUESTION);
    run.child.stdin.write('1\n');
    assert.equal(await run.exited, 0, run.output());
    const out = run.output();
    assert.deepEqual(target.seen.promptModes, ['default'], 'the prompt went out only after mode became default');
    assert.deepEqual(target.seen.answers, [ALLOW_ONCE], 'the only approval is the option the user chose');
    assert.deepEqual(clientFrameViolations(target.seen), []);
    const created = [...target.store.sessions.values()].find((s) => s !== target.existing);
    assert.equal(created.title, 'Quickstart demo');
    assert.equal(created.deleted, true);
    assert.equal(target.existing.deleted, false, 'a chat the client did not create is never deleted');
    for (const line of [
      '[commands] /fixture-check /fixture-check-all',
      '[config] mode yolo -> default',
      `Agent: ${REPLY}`,
      '[turn] ended: end_turn',
      `[list] found, cwd ${CWD}`,
      '[title] saved as "Quickstart demo"',
      'replay_complete came before the reply',
      'listed afterwards: no',
    ])
      assert.ok(out.includes(line), `missing "${line}" in:\n${out}`);
    assert.ok(!out.includes(FICTIONAL_TOKEN), 'the token is never printed');
  });

  test('skips the prompt if the session still reports unattended mode after the switch', async () => {
    target = await startTarget('permission', 'yolo');
    const run = runClient(['--url', target.url, '--cwd', CWD]);
    run.child.stdin.end();
    assert.equal(await run.exited, 1, run.output());
    assert.match(run.output(), /interactive mode/i);
    assert.deepEqual(target.seen.promptModes, []);
  });

  test('declines a request when no answer can be read and keeps the session without --delete-session', async () => {
    target = await startTarget('permission');
    const run = runClient(['--url', target.url, '--cwd', CWD]);
    run.child.stdin.end();
    assert.equal(await run.exited, 0, run.output());
    assert.deepEqual(target.seen.answers, [DECLINED]);
    assert.deepEqual(clientFrameViolations(target.seen), []);
    assert.ok(run.output().includes('[permission] declined'), run.output());
    assert.ok(run.output().includes('stays in Mainframe'), run.output());
    assert.ok([...target.store.sessions.values()].every((s) => !s.deleted));
  });

  test('Ctrl-C cancels the turn, and the withdrawn request is answered as cancelled', async () => {
    target = await startTarget('permission');
    const run = runClient(['--url', target.url, '--cwd', CWD]);
    await run.waitFor(QUESTION);
    run.child.kill('SIGINT');
    assert.equal(await run.exited, 0, run.output());
    for (const line of [
      '[cancel] sent session/cancel',
      '[permission] withdrawn by the agent',
      '[turn] ended: cancelled',
    ])
      assert.ok(run.output().includes(line), `missing "${line}" in:\n${run.output()}`);
    assert.deepEqual(target.seen.answers, [DECLINED]);
    assert.deepEqual(clientFrameViolations(target.seen), []);
  });

  test('stops with an error instead of waiting when the daemon goes away during a turn', async () => {
    target = await startTarget('permission');
    const run = runClient(['--url', target.url, '--cwd', CWD]);
    await run.waitFor(QUESTION);
    await target.close();
    target = undefined;
    assert.equal(await run.exited, 1, run.output());
    assert.ok(run.output().includes('closed before the turn ended'), run.output());
  });

  for (const { name, args, env, refusal } of [
    { name: 'no endpoint', args: ['--cwd', CWD], refusal: 'usage:' },
    { name: 'a relative cwd', args: ['--url', 'ws://127.0.0.1:1/acp/x', '--cwd', 'project'], refusal: 'absolute' },
    {
      name: 'a token in the URL',
      args: ['--url', `ws://127.0.0.1:1/acp/x?token=${FICTIONAL_TOKEN}`, '--cwd', CWD],
      refusal: 'MAINFRAME_ACP_TOKEN',
    },
    {
      name: 'a token over plain ws:// to another host',
      args: ['--url', 'ws://192.0.2.44:31415/acp/x', '--cwd', CWD],
      env: { MAINFRAME_ACP_TOKEN: FICTIONAL_TOKEN },
      refusal: 'wss://',
    },
  ]) {
    test(`refuses ${name} before connecting`, async () => {
      target = undefined;
      const run = runClient(args, env);
      assert.equal(await run.exited, 1);
      assert.ok(run.output().includes(refusal), run.output());
      assert.ok(!run.output().includes(FICTIONAL_TOKEN), 'the token is never printed');
    });
  }
});
