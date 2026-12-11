import { EFFORTS } from './catalog.mjs';
import { composer, confirmDialog } from './composer.mjs';
import { START } from './interact.mjs';
import { effortSection, modelMenu, options, permissionMenu } from './picker.mjs';

const chat = { ...START, proxy: false };
const codex = { ...chat, adapter: 'codex', model: 'gpt-6.2-sol' };

const state = (title, text, body, width = 340) =>
  `<div class="state" style="--w:${width}px"><p><b>${title}</b> ${text}</p>${body}</div>`;
const snip = (s, withOptions) => `<div class="snip tune">${effortSection(s)}${withOptions ? options(s) : ''}</div>`;
const menu = (s) => modelMenu({ open: 'model', ...s });
const permissions = (title, text, s) => state(title, text, permissionMenu({ ...chat, open: 'perm', ...s }), 320);
const framed = (title, text, s, width, height) =>
  state(
    title,
    text,
    `<div class="frame" style="width:${width}px;height:${height}px">${composer({ ...chat, width: width - 48, ...s })}</div>`,
    width,
  );
const overlay = (title, text, s, menuHtml, width, dialog) =>
  `<div class="state" style="--w:${width}px"><p><b>${title}</b> ${text}</p><div class="frame" style="width:${width}px;height:${dialog.height}px">${composer(s, menuHtml)}${confirmDialog(
    s,
  )
    .replace('class="dlg', `style="${dialog.at}" class="dlg`)
    .replace('btn line"', 'btn line is-focus"')}</div></div>`;

const EFFORT = [
  ['Chosen.', 'A solid thumb. Use default gives it up.', { ...codex, effort: 'xhigh' }],
  ['Not chosen.', 'A dashed thumb on the inherited level, and who set it.', { ...codex, effort: null }],
  [
    'Not chosen, not known yet.',
    'The config could not be read: no thumb, no guess.',
    { ...codex, effort: null, unknown: true },
  ],
  ['Arrow keys.', 'The outline moves. Nothing is sent until Enter or Tab.', { ...codex, ask: 'max', focus: 'effort' }],
  [
    'Dragging.',
    'The thumb follows the pointer and the old level stays marked. Release sends one change.',
    { ...codex, drag: 0.74 },
  ],
  [
    'Waiting for the warning.',
    'Solid is in use, outline is asked for. Cancel removes the outline.',
    { ...codex, ask: 'ultra', confirm: { kind: 'effort' } },
  ],
  ['Ultracode on.', 'Locked at Extra-high, and it says by what.', { ...chat, ultracode: true }],
  ['No effort levels.', 'Same height, so nothing jumps. Options it lacks are off.', { ...chat, model: 'haiku-4-5' }],
];
const LEVELS = [
  ['Three levels.', '', { ...chat, model: 'opus-4-5' }],
  ['Four levels.', 'Opus 4.6 has no Extra-high.', { ...chat, model: 'opus-4-6', effort: 'max' }],
];

export const stateBody = () => `<h1>Model picker: model and effort states</h1>
<p>Panels are 340 px wide, as in the composer. Levels are each model’s own.</p>
<h2>The effort slider</h2>
<div class="grid">${EFFORT.map(([title, text, s]) => state(title, text, snip(s, title.startsWith('No effort') || title.startsWith('Ultracode')))).join('')}</div>
<h2>How many levels</h2>
<div class="grid">${LEVELS.map(([title, text, s]) => state(title, text, snip(s))).join('')}
${state('One level.', 'Nothing to slide. No shipped model has this today.', snip({ ...chat, levels: ['high'] }))}
${state('Eight levels.', 'The whole scale. From seven on: the ends and the one in use.', snip({ ...codex, levels: Object.keys(EFFORTS), effort: 'high' }))}</div>
<h2>The list</h2>
<div class="grid">
${state('New chat, unchosen effort.', 'The row in use keeps its level and bars in view, greyed while inherited.', menu({ ...codex, effort: null, mid: false }))}
${state('Hover.', 'Bars show what a click on the name gives: today’s effort, clamped to the model.', menu({ ...chat, hi: 'opus-5' }))}
${state('Sweep.', 'The bar under the pointer names its level. One click picks both.', menu({ ...chat, hi: 'fable-5-2', sweep: 'max' }))}
${state('Keyboard.', '↑↓ move, ←→ change the level, Enter picks.', menu({ ...codex, hi: 'gpt-6.1-terra', sweep: 'ultra', byKeys: true }))}
${state('41 models.', 'Search appears when a provider lists more than 20. Older models and the proxy stay folded.', menu({ ...chat, proxy: true }))}
${state('Folds open.', 'The list scrolls. Proxy models have no levels, so the name gets the room.', menu({ ...chat, proxy: true, model: 'opus-4-6', effort: 'max', folds: { older: true, group: true }, from: 8 }))}
${state('Searching.', 'Folded models count too.', menu({ ...chat, proxy: true, rows: 12, query: 'code', hi: 'proxy-moonshot-kimi-k3-code' }))}
${state('No match.', '', menu({ ...chat, proxy: true, rows: 12, query: 'gemma' }))}
${state('Another provider, mid-chat.', 'A tab only browses. Picking a model or a bar switches the chat in place.', menu({ ...chat, browse: 'codex', hi: 'gpt-6.2-astra', sweep: 'high', rows: 11 }))}
${state('Switch blocked.', 'The tab is off and says why.', menu({ ...chat, blocked: 'Send or cancel queued messages before switching providers' }))}
${state('Pick pending.', 'A spinner takes the check’s place. The rest waits.', menu({ ...chat, pending: 'sonnet-5-5' }))}
${state('Running another model.', 'The running model and the selected one, by name.', menu({ ...codex, model: 'gpt-6.2-astra', running: 'gpt-6.2-sol' }))}
</div>
<h2>In the chat</h2>
<div class="grid">${overlay('Model and effort, mid-chat.', 'Today’s dialog, asked once for both. The menu stays open behind it. Cancel changes nothing.', { ...chat, open: 'model', hi: 'sonnet-5-5', sweep: 'max', confirm: { kind: 'both' } }, undefined, 788, { height: 640, at: 'left:544px;top:152px' })}
<div class="stack">${framed('While a turn runs.', 'The model is locked and says when it applies.', { turn: true, tip: 'Model changes apply after this turn' }, 660, 160)}
${state('Side chat.', 'No provider tabs.', menu({ ...chat, side: true }))}</div></div>`;

export const permissionStatesBody = () => `<h1>Model picker: permission states</h1>
<p>One slider in its own composer menu. An icon, a name and a sentence carry each mode; amber only adds to them.</p>
<h2>Modes</h2>
<div class="grid">
${permissions('Interactive.', '', { perm: 'default' })}
${permissions('Auto-Edits.', '', {})}
${permissions('Auto.', 'Only where the agent supports it.', { perm: 'auto' })}
${permissions('Unattended.', 'On, after the question below.', { perm: 'yolo' })}
${permissions('No Auto.', 'Three stops, evenly spread.', { noAuto: true })}
${permissions('Plan mode.', 'Sets the mode that follows the plan.', { plan: true })}
${permissions('Running as another mode.', 'The slider shows what you asked for, the line what runs.', { perm: 'auto', effective: 'acceptEdits' })}
${permissions('Arrow keys.', 'The outline moves. Enter or Tab applies.', { permAsk: 'auto', focus: 'perm' })}
</div>
<h2>Going Unattended</h2>
<div class="grid">
${permissions('1. Dragging there.', 'Preview only. The old stop stays marked.', { permDrag: 1 })}
${overlay('2. Released.', 'The thumb goes back to Auto-Edits, an outline marks the request, and today’s question opens. Cancel has the focus.', { ...chat, width: 572, open: 'perm', permAsk: 'yolo', confirm: 'yolo' }, undefined, 620, { height: 372, at: 'left:200px;top:22px' })}
${permissions('3. After Cancel.', 'The outline is gone, nothing was sent, focus is back on the slider.', { focus: 'perm' })}
</div>
<h2>In the composer</h2>
<div class="grid lean">
${framed('Plan mode.', 'As today.', { plan: true }, 620, 128)}
${framed('Unattended.', 'As today.', { perm: 'yolo' }, 620, 128)}
${framed('Running as another mode.', 'The dot marks the difference, as today.', { perm: 'auto', effective: 'acceptEdits' }, 620, 128)}
${framed('While a turn runs.', 'Permissions still open; the model does not.', { turn: true, open: 'perm' }, 620, 260)}
</div>`;
