/** What the mock agents answer. A session replays one file, so there is a file for every session a run may open. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RECORDINGS } from './setup.mjs';

const SESSIONS = 200;
const TURNS = 30;
const result = {
  total_cost_usd: 0.001,
  usage: { input_tokens: 1200, output_tokens: 40 },
  subtype: 'success',
  is_error: false,
};
const say = (text) => ({ dir: 'out', method: 'onMessage', args: [[{ type: 'text', text }], null], delayMs: 60 });
const call = (id, tool, args) => ({
  dir: 'out',
  method: 'mcp_call',
  args: [{ toolUseId: `toolu_${id}`, tool, arguments: args }],
  delayMs: 80,
});

function turn(session, events) {
  return [
    { dir: 'in', method: 'sendMessage', args: [''], delayMs: 0 },
    { dir: 'out', method: 'onInit', args: [session], delayMs: 20 },
    ...events,
    { dir: 'out', method: 'onResult', args: [result], delayMs: 120 },
  ];
}

const REPLIES = [
  'The cart adds up prices but ignores quantity. I would start in `src/cart.ts`.',
  'Done. The total now multiplies each price by its quantity.',
  'I checked the change again and found nothing else to fix.',
];
const reply = (session) =>
  Array.from({ length: TURNS }, (_, i) => turn(session, [say(REPLIES[i % REPLIES.length])])).flat();

const PAGE = '<!doctype html><title>Cart report</title><h1>Cart report</h1><p>Totals now include quantity.</p>';
/** The second mock provider uses the daemon's tools: a page, then an artifact draft, then a question for a bot. */
const actions = (session) => [
  ...turn(session, [
    say('I will put the findings on a page.'),
    call(`page_${session}`, 'html_render', { title: 'Cart report', html: PAGE }),
    say('The page is ready.'),
  ]),
  ...turn(session, [
    call(`draft_${session}`, 'artifact_create', { title: 'Storefront guide', entrypoint: 'README.md' }),
    say('I saved a draft.'),
  ]),
  ...turn(session, [
    call(`ask_${session}`, 'handoff_propose', { specialist: 'Reviewer', question: 'Is the cart total right?' }),
    say('The reviewer can look at this.'),
  ]),
  ...reply(session),
];

/** A command that waits for the person's answer on screen. What they answer changes nothing in the script. */
function permission(session, id, command) {
  const toolUseId = `toolu_ask_${session}_${id}`;
  const request = { requestId: `ask_${session}_${id}`, toolName: 'Bash', toolUseId, input: { command } };
  const use = { type: 'tool_use', id: toolUseId, name: 'Bash', input: { command } };
  const done = { type: 'tool_result', toolUseId, content: 'Done.', isError: false };
  return [
    { ...say(''), args: [[use], null] },
    { dir: 'out', method: 'onPermission', args: [{ ...request, suggestions: [] }], delayMs: 80 },
    { dir: 'in', method: 'respondToPermission', args: [{ requestId: request.requestId, toolUseId }], delayMs: 0 },
    { dir: 'out', method: 'onToolResult', args: [[done], null], delayMs: 80 },
  ];
}

/** One step of a scripted turn: `{say}`, `{tool, args}`, `{ask: command}`, `{cron: prompt}`, `{write: {path: text}}` or `{wait: seconds}`. */
function step(session, id, { say: text, tool, args, ask, cron, write, wait }) {
  if (ask) return permission(session, id, ask);
  if (write) return [{ dir: 'fx', method: '', args: [], delayMs: 0, files: files(write) }];
  if (tool) return [call(`${tool}_${session}_${id}`, tool, args ?? {})];
  if (wait) return [{ ...say('Working on it.\n\n'), delayMs: wait * 1000 }];
  if (!cron) return [say(text)];
  const toolUseId = `toolu_cron_${session}_${id}`;
  const input = { cron: '0 9 * * *', prompt: cron, recurring: true };
  return [
    { ...say(''), args: [[{ type: 'tool_use', id: toolUseId, name: 'CronCreate', input }], null] },
    {
      dir: 'out',
      method: 'onToolResult',
      args: [[{ type: 'tool_result', toolUseId, content: `Scheduled job cron-${id}.`, isError: false }], null],
      delayMs: 80,
    },
  ];
}
const files = (write) => Object.entries(write).map(([file, content]) => ({ path: file, content }));

function scripted(turns) {
  return (session) => [
    ...turns.flatMap((steps, t) =>
      turn(
        session,
        steps.flatMap((one, i) => step(session, `${t}${i}`, one)),
      ),
    ),
    ...reply(session),
  ];
}

const lines = (events) => events.map((event) => JSON.stringify(event)).join('\n') + '\n';
function record(key, events) {
  for (let n = 0; n < SESSIONS; n++)
    writeFileSync(path.join(RECORDINGS, `${key}.${n}.ndjson`), lines(events(`${key}-${n}`)));
}

/** A session reads its file when it opens, so a script decides what both providers do in every session opened after it. */
export function play(script) {
  mkdirSync(RECORDINGS, { recursive: true });
  const events = script && scripted(JSON.parse(readFileSync(script, 'utf8')));
  record('reply', events ?? reply);
  record('actions', events ?? actions);
}
