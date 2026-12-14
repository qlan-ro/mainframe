import { EFFORTS, FEATURES, PERMISSIONS, clampEffort, permission, providers } from './catalog.mjs';
import { icon } from './icons.mjs';
import { mark } from './marks.mjs';
import { bars, emptySlider, stepSlider } from './slider.mjs';

const ROW = 32;
const MAX_ROWS = 10;

export const provider = (s, id) => providers(s.proxy).find((item) => item.id === id);
const everyModel = (s) => providers(s.proxy).flatMap((item) => item.models);
export const byId = (s, id) => everyModel(s).find((model) => model.id === id);
/** `levels` stands in for a ladder no shipped model has. */
export const current = (s) => ({ ...byId(s, s.model), ...(s.levels && { efforts: s.levels }) });
export const shown = (s) => s.browse ?? current(s).src;
/** Claude and the proxy share an adapter: moving between them is not a provider switch. */
export const sameAdapter = (s, a, b) => provider(s, a).adapter === provider(s, b).adapter;

/** What picking `model` from its row gives: the chat's effort, clamped; else the provider's own. */
export function carried(s, model) {
  if (s.ultracode && model.features.includes('ultracode')) return { level: 'xhigh', locked: true };
  const own = s.effort ?? provider(s, model.src).fallback.level;
  return { level: clampEffort(own, model.efforts), inherited: s.effort == null };
}

/** A query searches every provider; the leading mark says whose each hit is. */
export function sections(s) {
  const query = (s.query ?? '').trim().toLowerCase();
  if (query) {
    const words = query.split(/\s+/);
    const hits = everyModel(s).filter((model) => words.every((word) => model.label.toLowerCase().includes(word)));
    return hits.length ? [{ id: 'hits', rows: hits, open: true }] : [];
  }
  const { models } = provider(s, shown(s));
  return [
    { id: 'main', rows: models.filter((model) => !model.older), open: true },
    { id: 'older', label: 'Older models', rows: models.filter((model) => model.older), open: Boolean(s.folds?.older) },
  ].filter((section) => section.rows.length > 0);
}

/** `rows` holds the height the menu opened with: switching glyphs or searching never moves the strip. */
export const listRows = (s) => s.rows || Math.min(Math.max(stopsOf(s).length, 3), MAX_ROWS);

/** Focusable ids, top to bottom. */
export const stopsOf = (s) =>
  sections(s).flatMap((section) => [
    ...(section.label ? [`fold:${section.id}`] : []),
    ...(section.open ? section.rows.map((model) => model.id) : []),
  ]);

function strip(s) {
  const browsed = shown(s);
  const tabs = providers(s.proxy)
    .map((item) => {
      const off = s.blocked && !sameAdapter(s, item.id, current(s).src);
      const on = item.id === browsed;
      return `<button type="button" class="src" data-k="${item.id}" data-act="tab" data-id="${item.id}" role="tab" aria-selected="${on}" aria-label="${item.name}" title="${item.name}" tabindex="${on ? 0 : -1}" ${off ? 'disabled' : ''}>${mark(item.id, 17)}</button>`;
    })
    .join('');
  return `<div class="strip" data-k="strip"><div class="tabs" data-k="tabs" role="tablist" aria-label="Provider"><button type="button" class="src fav" data-k="fav" aria-label="Favourites, prototype only" title="Favourites: prototype only" disabled>${mark('star', 16)}</button>${tabs}</div><button type="button" class="src add" data-k="add" aria-label="Add a provider, prototype only" title="Add a provider: prototype only">${icon('plus', 15)}</button></div>`;
}

function levels(s, model, lit) {
  if (model.efforts.length === 0) return '';
  const { level, locked, inherited } = carried(s, model);
  const swept = lit && s.sweep ? s.sweep : null;
  const mode = swept ? 'sweep' : inherited ? 'inherited' : 'set';
  const name = `${locked ? icon('lock', 12) : ''}${EFFORTS[swept ?? level]}`;
  return `<span class="lv${lit ? ' is-shown' : ''}" data-k="lv" data-mode="${mode}"><span data-k="name">${name}</span>${locked || model.efforts.length === 1 ? '' : bars(model.efforts, swept ?? level, mode)}</span>`;
}

function row(s, model) {
  const selected = model.id === s.model;
  const lit = s.hi === model.id;
  const { level } = carried(s, model);
  const swept = lit && s.sweep ? s.sweep : null;
  const spoken = [model.label, level && EFFORTS[swept ?? level], selected && 'selected'].filter(Boolean).join(', ');
  const tail =
    s.pending === model.id ? icon('loader-circle', 14, 'spin') : selected && !s.pending ? icon('check', 14) : '';
  const tab = lit || (!s.hi && selected) ? 0 : -1;
  return `<div class="row${lit ? ' is-lit' : ''}${lit && s.byKeys ? ' is-focus' : ''}" data-k="${model.id}" data-act="row" data-id="${model.id}" role="option" aria-selected="${selected}" aria-label="${spoken}" tabindex="${tab}" ${s.pending ? 'aria-disabled="true"' : ''}><span class="rm" data-k="rm">${mark(model.src, 16)}</span><span class="nm" data-k="nm">${model.label}</span><span class="ck" data-k="ck">${tail}</span>${levels(s, model, lit)}</div>`;
}

function list(s) {
  const body = sections(s)
    .map((section) => {
      const id = `fold:${section.id}`;
      const lit = s.hi === id ? ` is-lit${s.byKeys ? ' is-focus' : ''}` : '';
      const head = section.label
        ? `<div class="fold${lit}" data-k="${id}" data-act="fold" data-id="${section.id}" role="button" aria-expanded="${section.open}" tabindex="${s.hi === id ? 0 : -1}"><span class="rm">${icon('chevron-right', 13)}</span><span>${section.label}</span><span class="count">${section.rows.length}</span></div>`
        : '';
      return head + (section.open ? section.rows.map((model) => row(s, model)).join('') : '');
    })
    .join('');
  const name = s.query ? 'Models' : `${provider(s, shown(s)).name} models`;
  const none = `<p class="none" data-k="none" role="status">No model matches “${s.query}”.</p>`;
  return `<div class="list${s.pending ? ' is-waiting' : ''}" data-k="list" role="listbox" aria-label="${name}" style="height:${listRows(s) * ROW}px;--from:${s.from ?? 0}">${body || none}</div>`;
}

function effortSide(s, model) {
  const { fallback } = provider(s, model.src);
  if (s.ultracode && model.features.includes('ultracode'))
    return `<span data-k="side" class="from">Set by Ultracode</span>`;
  if (s.ask && !s.confirm) return `<span data-k="side" class="from"><kbd>↵</kbd> apply <kbd>esc</kbd> undo</span>`;
  if (s.unknown) return `<span data-k="side" class="from">Codex decides when it starts</span>`;
  if (s.effort == null) return `<span data-k="side" class="from">From ${fallback.from}</span>`;
  return `<button type="button" data-k="reset" class="link" data-act="reset" title="${EFFORTS[clampEffort(fallback.level, model.efforts)]}, from ${fallback.from}">${icon('rotate-ccw', 12)}Use default</button>`;
}

/** The model in use, by its short name, over its effort slider. */
export function effortSection(s) {
  const model = current(s);
  const { level, locked } = carried(s, model);
  const look = locked ? 'locked' : s.unknown ? 'unknown' : s.effort == null && s.drag == null ? 'inherit' : 'set';
  const slider =
    model.efforts.length === 0
      ? emptySlider('No effort levels')
      : model.efforts.length === 1
        ? emptySlider(`${EFFORTS[level]} is the only level`)
        : stepSlider({
            id: 'effort',
            label: `Effort for ${model.label}`,
            stops: model.efforts.map((id) => ({ id, label: EFFORTS[id] })),
            value: s.unknown ? null : level,
            ask: s.ask,
            drag: s.drag,
            focus: s.focus === 'effort',
            look,
          });
  return `<div class="head" data-k="head"><span class="cap" data-k="cap">${mark(model.src, 15)}<span class="lbl" data-k="lbl">${model.short}</span></span>${model.efforts.length > 1 ? effortSide(s, model) : ''}</div>${slider}`;
}

function featureChip(s, model, key) {
  const feature = FEATURES[key];
  if (feature.prototype)
    return `<button type="button" class="opt" data-k="${key}" data-act="proto" aria-haspopup="menu" aria-label="${feature.label}, prototype only" title="${feature.hint}">${icon(feature.icon, 14)}${feature.label}${icon('chevron-up', 12)}</button>`;
  const able = model.features.includes(key);
  const on = able && Boolean(s[key]);
  const hint = able ? `${feature.name}: ${feature.hint}` : `${model.label} has no ${feature.name}`;
  const glyph = key === 'fast' ? mark('bolt', 14) : icon(feature.icon, 14);
  return `<button type="button" class="opt" data-k="${key}" data-act="opt" data-id="${key}" data-feature="${key}" aria-pressed="${on}" title="${hint}" ${able ? '' : 'disabled'}>${glyph}${feature.label}</button>`;
}

/** The permission mode, again: a shortcut to the same slider the composer opens. */
function permissionChip(s) {
  const mode = permission(s.perm);
  return `<button type="button" class="opt pm" data-k="fperm" data-act="sub" data-id="perm" ${s.perm === 'yolo' ? 'data-tone="warn"' : ''} aria-haspopup="dialog" aria-expanded="${s.sub === 'perm'}" aria-label="Permissions: ${mode.label}">${icon('shield-check', 16)}${mode.label}${icon('chevron-up', 12)}</button>`;
}

export function footer(s) {
  const model = current(s);
  const offered = Object.keys(FEATURES).filter((key) =>
    provider(s, model.src).models.some((item) => item.features.includes(key)),
  );
  const chips = offered.map((key) => featureChip(s, model, key)).join('');
  return `<div class="foot" data-k="foot">${chips}${s.combined ? '' : `<span class="gap"></span>${permissionChip(s)}`}</div>`;
}

function tune(s) {
  if (!sameAdapter(s, shown(s), current(s).src) && !s.query) {
    const { name } = provider(s, shown(s));
    return `<div class="tune" data-k="tune"><p class="note" data-k="note">${s.mid ? `Picking a model switches this chat to ${name}. It gets the history with your next message.` : `Picking a model starts this chat with ${name}.`}</p></div>`;
  }
  return `<div class="tune${s.pending ? ' is-busy' : ''}" data-k="tune">${effortSection(s)}</div>`;
}

export function modelMenu(s) {
  const search = `<label class="find" data-k="find">${icon('search', 15)}<input data-k="input" data-act="search" type="text" placeholder="Search models…" aria-label="Search models" value="${s.query ?? ''}"></label>`;
  const blocked = s.blocked ? `<p class="info" data-k="blocked">${s.blocked}</p>` : '';
  const running = s.running
    ? `<p class="info" data-k="run">Current: ${byId(s, s.running).label} · Selected: ${current(s).label}</p>`
    : '';
  const combined = s.combined ? `<hr data-k="hr2">${permissionSection(s)}` : '';
  const sub = s.sub === 'perm' ? `<div class="pop permissions sub" data-k="sub">${permissionSection(s)}</div>` : '';
  return `<div class="pop model" data-k="model" role="dialog" aria-label="Model and effort">${search}${s.side ? '' : strip(s)}${blocked}${running}${list(s)}<hr data-k="hr">${tune(s)}${combined}<hr data-k="hr3">${footer(s)}${sub}</div>`;
}

export function permissionSection(s) {
  const offered = PERMISSIONS.filter((mode) => mode.id !== 'auto' || !s.noAuto);
  const asked =
    s.permDrag != null ? offered[Math.round(s.permDrag * (offered.length - 1))] : permission(s.permAsk ?? s.perm);
  const side = s.permAsk && !s.confirm ? '<kbd>↵</kbd> apply <kbd>esc</kbd> undo' : s.plan ? 'After the plan' : '';
  const line = s.plan
    ? `${asked.hint}, after the plan.`
    : s.effective
      ? `This session is running as ${permission(s.effective).label}.`
      : `${asked.hint}.`;
  return `<div class="perm" data-k="perm"><div class="head" data-k="head"><span class="lbl">Permissions</span><span class="from">${side}</span></div>${stepSlider(
    {
      id: 'perm',
      label: 'Permissions',
      stops: offered,
      value: s.perm,
      ask: s.permAsk,
      drag: s.permDrag,
      focus: s.focus === 'perm',
      describedBy: 'perm-hint',
    },
  )}<p class="hint${s.effective ? ' is-warn' : ''}" data-k="hint" id="perm-hint">${line}</p></div>`;
}

export const permissionMenu = (s) =>
  `<div class="pop permissions" data-k="permissions" role="dialog" aria-label="Permissions">${permissionSection(s)}</div>`;
