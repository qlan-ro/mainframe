import { EFFORTS, FEATURES, PERMISSIONS, PROXY_GROUP, clampEffort, permission, providers } from './catalog.mjs';
import { icon } from './icons.mjs';
import { bars, emptySlider, stepSlider } from './slider.mjs';

const SEARCH_FROM = 20;
const ROW = 28;
const MAX_ROWS = 12;

export const find = (s, adapter, id) =>
  providers(s.proxy)
    .find((provider) => provider.id === adapter)
    .models.find((model) => model.id === id);
/** `levels` stands in for a ladder no shipped model has. */
export const current = (s) => ({ ...find(s, s.adapter, s.model), ...(s.levels && { efforts: s.levels }) });
export const provider = (s, id) => providers(s.proxy).find((item) => item.id === id);
export const hasSearch = (s) => providers(s.proxy).some((item) => item.models.length > SEARCH_FROM);

/** What picking `model` from its row gives: the chat's effort, clamped; else the provider's own. */
export function carried(s, adapter, model) {
  const locked = s.ultracode && model.features.includes('ultracode');
  if (locked) return { level: 'xhigh', locked };
  const own = s.effort ?? provider(s, adapter).fallback.level;
  return { level: clampEffort(own, model.efforts), inherited: s.effort == null };
}

export function sections(s) {
  const models = provider(s, s.browse ?? s.adapter).models;
  const query = (s.query ?? '').trim().toLowerCase();
  const hits = query
    ? models.filter((model) => query.split(/\s+/).every((word) => model.label.toLowerCase().includes(word)))
    : models;
  return [
    { id: 'main', rows: hits.filter((model) => !model.older && !model.group) },
    { id: 'older', label: 'Older models', rows: hits.filter((model) => model.older) },
    { id: 'group', label: PROXY_GROUP, rows: hits.filter((model) => model.group) },
  ]
    .filter((section) => section.rows.length > 0)
    .map((section) => ({ ...section, open: section.id === 'main' || query !== '' || Boolean(s.folds?.[section.id]) }));
}

/** Focusable ids, top to bottom. */
export const stopsOf = (s) =>
  sections(s).flatMap((section) => [
    ...(section.label && !s.query ? [`fold:${section.id}`] : []),
    ...(section.open ? section.rows.map((model) => model.id) : []),
  ]);

function tabs(s) {
  const shown = s.browse ?? s.adapter;
  return `<div class="tabs" data-k="tabs" role="tablist" aria-label="Provider">${providers(s.proxy)
    .map((item) => {
      const off = s.blocked && item.id !== s.adapter;
      return `<button type="button" data-k="${item.id}" data-act="tab" data-id="${item.id}" role="tab" aria-selected="${item.id === shown}" tabindex="${item.id === shown ? 0 : -1}" ${off ? 'disabled' : ''}><i class="dot" data-provider="${item.id}"></i>${item.name}</button>`;
    })
    .join('')}</div>`;
}

function row(s, model) {
  const adapter = s.browse ?? s.adapter;
  const selected = adapter === s.adapter && model.id === s.model;
  const lit = s.hi === model.id;
  const { level, locked, inherited } = carried(s, adapter, model);
  const swept = lit && s.sweep ? s.sweep : null;
  const mode = swept ? 'sweep' : inherited ? 'inherited' : 'set';
  const pending = s.pending === model.id;
  const spoken = [model.label, level && EFFORTS[swept ?? level], selected && 'selected'].filter(Boolean).join(', ');
  const levels =
    model.efforts.length === 0
      ? ''
      : `<span class="lv${lit || selected ? ' is-shown' : ''}" data-k="lv" data-mode="${mode}"><span data-k="name">${locked ? icon('lock', 12) : ''}${EFFORTS[swept ?? level]}</span>${locked || model.efforts.length === 1 ? '' : bars(model.efforts, swept ?? level, mode)}</span>`;
  return `<div class="row${lit ? ' is-lit' : ''}${lit && s.byKeys ? ' is-focus' : ''}" data-k="${model.id}" data-act="row" data-id="${model.id}" role="option" aria-selected="${selected}" aria-label="${spoken}" tabindex="${lit || (!s.hi && selected) ? 0 : -1}" ${s.pending ? 'aria-disabled="true"' : ''}><span class="nm" data-k="nm">${model.label}</span>${levels}<span class="ck" data-k="ck">${pending ? icon('loader-circle', 14, 'spin') : selected && !s.pending ? icon('check', 16) : ''}</span></div>`;
}

function list(s) {
  const found = sections(s);
  const body = found
    .map((section) => {
      const id = `fold:${section.id}`;
      const head = !section.label
        ? ''
        : s.query
          ? `<div class="group" data-k="${id}">${section.label}</div>`
          : `<div class="fold${s.hi === id ? ` is-lit${s.byKeys ? ' is-focus' : ''}` : ''}" data-k="${id}" data-act="fold" data-id="${section.id}" role="button" aria-expanded="${section.open}" tabindex="${s.hi === id ? 0 : -1}">${icon('chevron-right', 12)}<span>${section.label}</span><span class="count">${section.rows.length}</span></div>`;
      return head + (section.open ? section.rows.map((model) => row(s, model)).join('') : '');
    })
    .join('');
  const name = provider(s, s.browse ?? s.adapter).name;
  const none = `<p class="none" data-k="none" role="status">No ${name} model matches “${s.query}”.</p>`;
  const rows = Math.min(Math.max(s.rows ?? 0, stopsOf(s).length, 3), MAX_ROWS);
  return `<div class="list${s.pending ? ' is-waiting' : ''}" data-k="list" role="listbox" aria-label="${name} models" style="height:${rows * ROW}px;--from:${s.from ?? 0}">${body || none}</div>`;
}

function effortSide(s, model) {
  if (s.ultracode && model.features.includes('ultracode'))
    return `<span data-k="side" class="from">Set by Ultracode</span>`;
  if (s.ask && !s.confirm) return `<span data-k="side" class="from"><kbd>↵</kbd> apply <kbd>esc</kbd> undo</span>`;
  if (s.unknown) return `<span data-k="side" class="from">Codex decides when it starts</span>`;
  if (s.effort == null) return `<span data-k="side" class="from">From ${provider(s, s.adapter).fallback.from}</span>`;
  return `<button type="button" data-k="reset" class="link" data-act="reset" title="${EFFORTS[clampEffort(provider(s, s.adapter).fallback.level, model.efforts)]}, from ${provider(s, s.adapter).fallback.from}">${icon('rotate-ccw', 12)}Use default</button>`;
}

export function effortSection(s) {
  const model = current(s);
  const locked = s.ultracode && model.features.includes('ultracode');
  const { level } = carried(s, s.adapter, model);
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
            look: locked ? 'locked' : s.unknown ? 'unknown' : s.effort == null && s.drag == null ? 'inherit' : 'set',
          });
  return `<div class="head" data-k="head"><span class="lbl" data-k="lbl">Effort for ${model.label}</span>${model.efforts.length > 1 ? effortSide(s, model) : ''}</div>${slider}`;
}

export function options(s) {
  const model = current(s);
  const offered = Object.keys(FEATURES).filter((key) =>
    provider(s, s.adapter).models.some((item) => item.features.includes(key)),
  );
  return `<div class="opts" data-k="opts">${offered
    .map((key) => {
      const able = model.features.includes(key);
      const on = able && Boolean(s[key]);
      const hint = able ? FEATURES[key].hint : `${model.label} has no ${FEATURES[key].name}`;
      return `<button type="button" class="opt" data-k="${key}" data-act="opt" data-id="${key}" aria-pressed="${on}" title="${hint}" ${able ? '' : 'disabled'}>${icon(on ? 'check' : FEATURES[key].icon, 14)}${FEATURES[key].label}</button>`;
    })
    .join('')}</div>`;
}

function tune(s) {
  if (s.browse && s.browse !== s.adapter) {
    const name = provider(s, s.browse).name;
    return `<div class="tune" data-k="tune"><p class="note" data-k="note">${s.mid ? `Picking a model switches this chat to ${name}. It gets the history with your next message.` : `Picking a model starts this chat with ${name}.`}</p></div>`;
  }
  return `<div class="tune${s.pending ? ' is-busy' : ''}" data-k="tune">${effortSection(s)}${options(s)}</div>`;
}

export function modelMenu(s) {
  const search = hasSearch(s)
    ? `<label class="find" data-k="find">${icon('search', 14)}<input data-k="input" data-act="search" type="text" placeholder="Search models" aria-label="Search models" value="${s.query ?? ''}"></label>`
    : '';
  const running = s.running
    ? `<p class="info" data-k="run">Current: ${find(s, s.adapter, s.running).label} · Selected: ${current(s).label}</p>`
    : '';
  return `<div class="pop model" data-k="model" role="dialog" aria-label="Model and effort">${search}${s.side ? '' : tabs(s)}${s.blocked ? `<p class="info" data-k="blocked">${s.blocked}</p>` : ''}${running}${list(s)}<hr data-k="hr">${tune(s)}${s.combined ? `<hr data-k="hr2">${permissionSection(s)}` : ''}${s.footer ?? ''}</div>`;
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
