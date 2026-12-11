import { EFFORTS, PERMISSIONS, PROXY_GROUP, permission } from './catalog.mjs';
import { composer } from './composer.mjs';
import { icon } from './icons.mjs';
import { START } from './interact.mjs';
import { bars, stepSlider } from './slider.mjs';
import { carried, find, permissionSection, provider } from './picker.mjs';

const chat = { ...START, proxy: false };
const codex = { ...chat, adapter: 'codex', model: 'gpt-6.2-sol' };

const narrow = (title, text, width, height, s, menu) =>
  `<div class="state"><p><b>${title}</b> ${text}</p><div class="frame" style="width:${width + 24}px;height:${height}px"><div class="tight">${composer({ ...chat, narrow: true, width, ...s }, menu)}</div></div></div>`;

const locked = (s) =>
  `<div class="pop model" data-k="model"><p class="info">Model changes apply after this turn</p><hr>${permissionSection(s)}</div>`;

function phoneRow(s, id) {
  const model = find(s, s.adapter, id);
  const { level, inherited } = carried(s, s.adapter, model);
  const selected = id === s.model;
  const open = s.levels === id;
  const shown = `<button type="button" class="m-lv" aria-expanded="${open}" aria-label="${model.label} effort: ${EFFORTS[level]}"><span>${EFFORTS[level]}</span>${bars(model.efforts, level, inherited ? 'inherited' : 'set')}${icon('chevron-down', 14)}</button>`;
  const slider = open
    ? `<div class="m-slide">${stepSlider({ id: 'effort', label: `Effort for ${model.label}`, stops: model.efforts.map((effort) => ({ id: effort, label: EFFORTS[effort] })), value: level, look: selected ? (inherited ? 'inherit' : 'set') : 'offer' })}<p>${s.line}</p></div>`
    : '';
  return `<div class="m-row${open ? ' is-open' : ''}"><div class="m-main"><span class="m-ck">${selected ? icon('check', 19) : ''}</span><span class="m-nm">${model.label}</span>${model.efforts.length ? shown : ''}</div>${slider}</div>`;
}

const phone = (title, text, sheetTitle, body, over = '') =>
  `<div class="state" style="--w:375px"><p><b>${title}</b> ${text}</p><div class="phone"><div class="m-sheet"><i class="m-grab"></i><div class="m-title">${sheetTitle}</div>${body}</div>${over}</div></div>`;

const tabs = (s) =>
  `<div class="m-tabs">${['claude', 'codex'].map((id) => `<span class="${id === s.adapter ? 'is-on' : ''}"><i class="dot" data-provider="${id}"></i>${provider(s, id).name}</span>`).join('')}</div>`;

const fold = (label, count) =>
  `<div class="m-row"><div class="m-main"><span class="m-ck is-fold">${icon('chevron-right', 16)}</span><span class="m-nm">${label}</span><span class="m-count">${count}</span></div></div>`;

/** The desktop menu's rules: secondary models folded, search from 20 models on. */
function phoneList(s) {
  const { models } = provider(s, s.adapter);
  const own = models.filter((model) => !model.older && !model.group);
  const count = (key) => models.filter((model) => model[key]).length;
  return `<div class="m-card">${own.map((model) => phoneRow(s, model.id)).join('')}${count('older') ? fold('Older models', count('older')) : ''}${count('group') ? fold(PROXY_GROUP, count('group')) : ''}</div>`;
}

const modelSheet = (s) =>
  `${s.proxy ? `<div class="m-find">${icon('search', 16)}Search models</div>` : ''}${tabs(s)}${phoneList(s)}
<div class="m-card"><div class="m-drill"><span>Permission mode</span><span>${permission(s.perm).label}${icon('chevron-right', 16)}</span></div><div class="m-drill"><span>Features</span><span>Off${icon('chevron-right', 16)}</span></div></div>`;

const permissionSheet = (s) =>
  `<div class="m-card m-pad">${stepSlider({ id: 'perm', label: 'Permissions', stops: PERMISSIONS, value: s.perm, ask: s.permAsk })}<p>${permission(s.permAsk ?? s.perm).hint}.</p></div>`;

const ALERT = `<div class="m-scrim"><div class="m-alert"><h4>Run this session unattended?</h4><p>The agent will run commands, edit files and use the network without asking you. It stops only when the turn ends or you stop it.</p><div><span>Cancel</span><span class="is-warn">Run unattended</span></div></div></div>`;

export const narrowBody = () => `<h1>Model picker: narrow composer and mobile sheet</h1>
<h2>Below 400 px, one chip</h2>
<div class="grid">
${narrow('384 px.', 'The chip opens one menu: model, effort, then permissions.', 384, 700, { open: 'model', combined: true })}
${narrow('280 px.', 'Below 320 px the chip is the mode alone, as today. The sliders name the ends and the choice.', 280, 700, { ...codex, open: 'model', combined: true, effort: 'xhigh' })}
${narrow('While a turn runs.', 'Only permissions are left to change.', 384, 280, { turn: true, open: 'model' }, locked({ ...chat }))}
</div>
<h2>Mobile sheet, light</h2>
<div class="grid">
${phone('Open.', 'Tap a name: that model at the level on its right.', 'Select model', modelSheet({ ...codex }))}
${phone('Levels open.', 'Tap the level on the right of a row. Nothing has changed yet.', 'Select model', modelSheet({ ...codex, levels: 'gpt-6.2-astra', line: 'Tap a level to switch to GPT-6.2-Astra.' }))}
${phone('Level tapped.', 'One change: model and effort.', 'Select model', modelSheet({ ...codex, model: 'gpt-6.2-astra', effort: 'max', levels: 'gpt-6.2-astra', line: '<u>Use default</u>' }))}
${phone('41 models, effort not chosen.', 'Same folds and search as desktop. Grey bars are the default.', 'Select model', modelSheet({ ...chat, proxy: true, effort: null }))}
${phone('Going Unattended.', 'The slider, then the same question as on desktop. Mobile does not ask today.', 'Permission mode', permissionSheet({ ...codex, permAsk: 'yolo' }), ALERT)}
</div>`;
