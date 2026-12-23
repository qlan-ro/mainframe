/** What the mock agents answer. A session replays one file, so there is a file for every session a run may open. */
import { mkdirSync, writeFileSync } from 'node:fs';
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

export function writeRecordings() {
  mkdirSync(RECORDINGS, { recursive: true });
  const lines = (events) => events.map((event) => JSON.stringify(event)).join('\n') + '\n';
  for (let n = 0; n < SESSIONS; n++) {
    writeFileSync(path.join(RECORDINGS, `reply.${n}.ndjson`), lines(reply(`reply-${n}`)));
    writeFileSync(path.join(RECORDINGS, `actions.${n}.ndjson`), lines(actions(`actions-${n}`)));
  }
}
