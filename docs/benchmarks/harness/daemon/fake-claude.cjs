#!/usr/bin/env node
// A made-up Claude CLI: answers control requests, and on a prompt "STREAM <deltas> <perSecond> <tools>"
// emits a turn in the CLI's stream-json format. No model, no network.
const rl = require('readline');
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('2.1.353 (Claude Code)');
  process.exit(0);
}
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const at = args.indexOf('--resume');
const sid = at >= 0 ? args[at + 1] : args[args.indexOf('--session-id') + 1] || 'made-up';
let n = 0;
const id = (p) => `${p}_${process.pid}_${++n}`;
const WORDS =
  'the build reads each file once and writes a short summary so that later steps can skip work they already did '.split(
    ' ',
  );
const init = () =>
  out({
    type: 'system',
    subtype: 'init',
    session_id: sid,
    uuid: id('i'),
    model: 'claude-opus-5-6',
    cwd: process.cwd(),
    tools: ['Bash', 'Read'],
    mcp_servers: [],
    slash_commands: [],
    permissionMode: 'default',
    claude_code_version: '2.1.353',
  });
const state = (s) =>
  out({ type: 'system', subtype: 'session_state_changed', state: s, session_id: sid, uuid: id('s') });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function turn(text, uuid) {
  const m = /STREAM (\d+) (\d+) (\d+)(?: (\d+))?/.exec(text);
  const [deltas, rate, tools, every] = m ? m.slice(1).map((x) => Number(x ?? 0)) : [20, 100, 0, 0];
  state('running');
  init();
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000, cache_creation_input_tokens: 10 };
  const se = (event) => out({ type: 'stream_event', session_id: sid, uuid: id('e'), parent_tool_use_id: null, event });
  for (let t = 0; t < tools; t++) {
    const mid = id('msg'),
      tid = id('toolu');
    if (every && t % every === 0)
      out({
        type: 'assistant',
        session_id: sid,
        uuid: id('a'),
        parent_tool_use_id: null,
        message: {
          id: mid,
          role: 'assistant',
          model: 'claude-opus-5-6',
          stop_reason: null,
          usage,
          content: [{ type: 'text', text: `Next I look at part ${t} of the module.` }],
        },
      });
    out({
      type: 'assistant',
      session_id: sid,
      uuid: id('a'),
      parent_tool_use_id: null,
      message: {
        id: mid,
        role: 'assistant',
        model: 'claude-opus-5-6',
        stop_reason: null,
        usage,
        content: [
          { type: 'tool_use', id: tid, name: 'Bash', input: { command: `step ${t}`, description: 'Run a step' } },
        ],
      },
    });
    out({
      type: 'user',
      session_id: sid,
      uuid: id('u'),
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: tid, content: 'line of output\n'.repeat(200) }],
      },
    });
    await wait(5);
  }
  const mid = id('msg');
  let full = '';
  se({ type: 'message_start', message: { id: mid, role: 'assistant', model: 'claude-opus-5-6', content: [], usage } });
  se({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  const start = Date.now();
  for (let i = 0; i < deltas;) {
    const due = Math.min(deltas, Math.ceil(((Date.now() - start) / 1000) * rate) + 1);
    for (; i < due; i++) {
      const w = WORDS[i % WORDS.length] + (i % 60 === 59 ? '\n\n' : ' ');
      full += w;
      se({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } });
    }
    await wait(4);
  }
  se({ type: 'content_block_stop', index: 0 });
  out({
    type: 'assistant',
    session_id: sid,
    uuid: id('a'),
    parent_tool_use_id: null,
    message: {
      id: mid,
      role: 'assistant',
      model: 'claude-opus-5-6',
      stop_reason: 'end_turn',
      usage,
      content: [{ type: 'text', text: full }],
    },
  });
  se({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage });
  se({ type: 'message_stop' });
  out({
    type: 'result',
    subtype: 'success',
    is_error: false,
    session_id: sid,
    uuid: id('r'),
    result: full,
    num_turns: 1,
    duration_ms: 1,
    duration_api_ms: 1,
    total_cost_usd: 0.01,
    usage,
    modelUsage: {},
  });
  state('idle');
}
let queue = Promise.resolve();
rl.createInterface({ input: process.stdin })
  .on('line', (line) => {
    let q;
    try {
      q = JSON.parse(line);
    } catch {
      return;
    }
    if (q.type === 'control_request') {
      const r =
        {
          get_settings: { applied: { model: 'claude-opus-5-6' } },
          initialize: { commands: [], models: [], agents: [] },
        }[q.request.subtype] || {};
      out({ type: 'control_response', response: { request_id: q.request_id, subtype: 'success', response: r } });
    } else if (q.type === 'user') {
      const c = q.message.content;
      const text = typeof c === 'string' ? c : c.map((b) => b.text || '').join(' ');
      queue = queue.then(() => {
        out({
          type: 'user',
          isReplay: true,
          uuid: q.uuid,
          session_id: sid,
          parent_tool_use_id: null,
          message: q.message,
        });
        return turn(text, q.uuid);
      });
    }
  })
  .on('close', () => process.exit(0));
