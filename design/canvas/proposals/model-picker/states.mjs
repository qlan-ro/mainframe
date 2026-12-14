import { EFFORTS } from './catalog.mjs';
import { composer, confirmDialog } from './composer.mjs';
import { CHAT } from './interact.mjs';
import { effortSection, footer, modelMenu, permissionMenu } from './picker.mjs';

const chat = { ...CHAT, proxy: false };
const codex = { ...chat, model: 'gpt-6.2-sol' };

const state = (title, text, body, width = 412) =>
  `<div class="state" style="--w:${width}px"><p><b>${title}</b> ${text}</p>${body}</div>`;
const snip = (s, withFooter) =>
  `<div class="snip"><div class="tune">${effortSection(s)}</div>${withFooter ? `<hr>${footer(s)}` : ''}</div>`;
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
  ['Chosen.', 'A solid thumb. Use default appears on hover and gives it up.', { ...codex, effort: 'xhigh' }],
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
  ['Ultracode on.', 'Locked at Extra High, and it says by what.', { ...chat, ultracode: true }],
  [
    'No effort levels.',
    'Same height, so nothing jumps. Footer options it lacks are off.',
    { ...chat, model: 'haiku-4-5' },
  ],
];
const LEVELS = [
  ['Three levels.', '', { ...chat, model: 'opus-4-5' }],
  ['Four levels.', 'Opus 4.6 has no Extra High.', { ...chat, model: 'opus-4-6', effort: 'max' }],
];

export const stateBody = () => `<h1>Model picker: model and effort states</h1>
<p>Panels are 412 px wide, as in the composer. Levels are each model’s own.</p>
<h2>The effort slider</h2>
<div class="grid">${EFFORT.map(([title, text, s]) => state(title, text, snip(s, title.startsWith('No effort') || title.startsWith('Ultracode')))).join('')}</div>
<h2>How many levels</h2>
<div class="grid">${LEVELS.map(([title, text, s]) => state(title, text, snip(s))).join('')}
${state('One level.', 'Nothing to slide. No shipped model has this today.', snip({ ...chat, levels: ['high'] }))}
${state('Eight levels.', 'The whole scale. From seven on: the ends and the one in use.', snip({ ...codex, levels: Object.keys(EFFORTS), effort: 'high' }))}</div>
<h2>The list</h2>
<div class="grid">
${state('Open, as the reference.', 'Nothing lit until the pointer or a key moves. The check sits beside the name in use.', menu({ ...codex, model: 'gpt-6.2-astra', fast: true, perm: 'auto' }))}
${state('New chat, unchosen effort.', 'A dashed thumb on the inherited level. Bars on a lit row are grey while inherited.', menu({ ...codex, effort: null, mid: false, hi: 'gpt-6.1-sol' }))}
${state('Hover.', 'Bars show what a click on the name gives: today’s effort, clamped to the model.', menu({ ...chat, hi: 'opus-5' }))}
${state('Sweep.', 'The bar under the pointer names its level. One click picks both.', menu({ ...chat, hi: 'fable-5-2', sweep: 'max' }))}
${state('Keyboard.', '↑↓ move, ←→ change the level, Enter picks.', menu({ ...codex, hi: 'gpt-6.1-terra', sweep: 'ultra', byKeys: true }))}
${state('Older models open.', 'The list scrolls past ten rows.', menu({ ...chat, model: 'opus-4-6', effort: 'max', folds: { older: true }, from: 4 }))}
${state('The proxy’s glyph.', 'Its 24 models have no levels, so the name gets the room.', menu({ ...chat, proxy: true, browse: 'proxy', hi: 'proxy-xai-grok-4-2' }))}
${state('Searching.', 'Every provider at once, folded models too. The mark says whose.', menu({ ...chat, proxy: true, rows: 10, query: 'astra', hi: 'gpt-6.2-astra' }))}
${state('No match.', '', menu({ ...chat, proxy: true, rows: 10, query: 'gemma' }))}
${state('Another provider, mid-chat.', 'A tab only browses. Picking a model or a bar switches the chat in place.', menu({ ...chat, browse: 'codex', hi: 'gpt-6.2-astra', sweep: 'high', rows: 10 }))}
${state('Switch blocked.', 'The other glyphs are off, and the menu says why.', menu({ ...chat, blocked: 'Send or cancel queued messages before switching providers' }))}
${state('Pick pending.', 'A spinner takes the check’s place. The rest waits.', menu({ ...chat, pending: 'sonnet-5-5' }))}
${state('Running another model.', 'The running model and the selected one, by name.', menu({ ...codex, model: 'gpt-6.2-astra', running: 'gpt-6.2-sol' }))}
</div>
<h2>In the chat</h2>
<div class="grid">${overlay('Model and effort, mid-chat.', 'Today’s dialog, asked once for both. The menu stays open behind it. Cancel changes nothing.', { ...chat, open: 'model', hi: 'sonnet-5-5', sweep: 'max', confirm: { kind: 'both' } }, undefined, 788, { height: 640, at: 'left:50%;top:44%' })}
<div class="stack">${framed('While a turn runs.', 'The model is locked and says when it applies.', { turn: true, tip: 'Model changes apply after this turn', tipEnd: true }, 660, 160)}
${state('Side chat.', 'No provider glyphs.', menu({ ...chat, side: true }))}</div></div>`;

export const permissionStatesBody = () => `<h1>Model picker: permission states</h1>
<p>One slider, from the composer’s left control or the model menu’s Auto chip. An icon, a name and a sentence carry each mode; amber only adds to them.</p>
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
${overlay('2. Released.', 'The thumb goes back to Auto-Edits, an outline marks the request, and today’s question opens. Cancel has the focus.', { ...chat, width: 572, open: 'perm', permAsk: 'yolo', confirm: 'yolo' }, undefined, 620, { height: 372, at: 'left:62px;top:22px' })}
${permissions('3. After Cancel.', 'The outline is gone, nothing was sent, focus is back on the slider.', { focus: 'perm' })}
</div>
<h2>In the composer</h2>
<div class="grid lean">
${framed('Plan mode.', 'The left control names the plan, then the mode.', { plan: true }, 620, 128)}
${framed('Unattended.', 'An amber chip, as today.', { perm: 'yolo' }, 620, 128)}
${framed('Running as another mode.', 'The dot marks the difference, as today.', { perm: 'auto', effective: 'acceptEdits' }, 620, 128)}
${framed('While a turn runs.', 'Permissions still open; the model does not.', { turn: true, open: 'perm' }, 620, 260)}
</div>`;
