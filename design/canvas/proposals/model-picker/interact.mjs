import { EFFORTS, FEATURES, PERMISSIONS, permission } from './catalog.mjs';
import { byId, carried, current, listRows, provider, sameAdapter, stopsOf } from './picker.mjs';
import { morph } from './morph.mjs';

/** A Claude chat with the proxy's 24 models: the boards' common case. */
export const CHAT = {
  proxy: true,
  model: 'opus-5-5',
  effort: 'high',
  perm: 'acceptEdits',
  mid: true,
  folds: {},
  log: [],
};
/** The owner's reference, as drawn: GPT-6.2-Astra at High, Fast on, Auto permissions. */
export const START = { ...CHAT, model: 'gpt-6.2-astra', fast: true, perm: 'auto' };

/** The proposal's behaviour on plain state. `draw(state)` returns the board's HTML. */
export class Picker {
  constructor(host, draw) {
    this.host = host;
    this.draw = draw;
    this.s = { ...START };
    for (const type of [
      'click',
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'pointerover',
      'keydown',
      'input',
      'focusout',
    ])
      host.addEventListener(type, (event) => this[type]?.(event));
    host.addEventListener('pointerleave', () => this.set({ sweep: null }));
    this.set({});
  }

  set(patch, focus) {
    Object.assign(this.s, patch);
    morph(this.host, this.draw(this.s));
    this.placeQuestion();
    if (focus) this.focus(focus);
  }

  /** Above the menu that asked, so both stay readable. */
  placeQuestion() {
    const question = this.host.querySelector('.ask-run');
    if (!question) return;
    const menu = this.host.querySelector('.pop').getBoundingClientRect();
    const frame = question.parentElement.getBoundingClientRect();
    const above = menu.top - frame.top - question.offsetHeight - 8;
    question.style.left = `${above >= 8 ? menu.left - frame.left : menu.left - frame.left - question.offsetWidth - 12}px`;
    question.style.top = `${above >= 8 ? above : menu.bottom - frame.top - question.offsetHeight}px`;
  }

  focus(selector) {
    const target = this.host.querySelector(selector);
    target?.focus({ preventScroll: true });
    if (target?.closest('.list')) target.scrollIntoView({ block: 'nearest' });
  }

  light(id, extra = {}) {
    this.set({ hi: id, sweep: null, ...extra }, id && `[data-k="${CSS.escape(id)}"]`);
  }

  open(which) {
    const { s } = this;
    if (s.open === which || (which === 'model' && s.turn)) return this.close();
    this.set({
      open: which,
      sub: null,
      browse: null,
      query: '',
      folds: { older: Boolean(current(s).older) },
      hi: null,
      sweep: null,
      ask: null,
      permAsk: null,
      rows: 0,
    });
    this.s.rows = listRows(this.s);
    this.focus(which === 'perm' ? '.perm .track' : '.row[aria-selected=true]');
  }

  close() {
    const trigger = this.s.open;
    this.set(
      { open: null, sub: null, hi: null, sweep: null, ask: null, permAsk: null, confirm: null },
      trigger && `.tb[data-k=${trigger}]`,
    );
  }

  // ── changes ──
  change(next, back) {
    const { s } = this;
    const moved = next.model && next.model !== s.model;
    const from = carried(s, current(s)).level;
    const model = moved ? byId(s, next.model) : current(s);
    const after = { ...s, ...next };
    const to = carried(after, model).level;
    const stepped = 'effort' in next && to !== from;
    const toggled = Object.keys(FEATURES).find((key) => key in next);
    if (!moved && !stepped && !toggled && next.effort === s.effort) return this.set({ ask: null, sweep: null });
    const kind = toggled ?? (moved && stepped ? 'both' : moved ? 'model' : 'effort');
    const switching = moved && !sameAdapter(s, model.src, current(s).src);
    if (s.mid && !s.quiet && !switching && (moved || stepped || toggled))
      return this.set({ confirm: { kind, next, back } }, '[data-act=cancel]');
    this.apply(next, back);
  }

  apply(next, back) {
    const { s } = this;
    const after = { ...s, ...next };
    const model = current(after);
    const level = carried(after, model).level;
    const toggled = Object.keys(FEATURES).find((key) => key in next);
    const said = toggled
      ? `${FEATURES[toggled].name} ${next[toggled] ? 'on' : 'off'}`
      : [
          next.model && model.label,
          'effort' in next ? (next.effort ? EFFORTS[level] : `default effort (${EFFORTS[level]})`) : null,
        ]
          .filter(Boolean)
          .join(', ');
    const moved = !sameAdapter(s, model.src, current(s).src);
    this.set(
      {
        ...next,
        confirm: null,
        ask: null,
        sweep: null,
        browse: null,
        log: [`${moved ? `Switch to ${provider(s, model.src).name}: ` : ''}${said}`, ...s.log],
      },
      back,
    );
  }

  pick(id, level) {
    const { s } = this;
    if (s.blocked && !sameAdapter(s, byId(s, id).src, current(s).src)) return;
    const next = { model: id, ...(level ? { effort: level } : {}) };
    if (level) this.set({ hi: id, sweep: level });
    this.change(next, `.row[data-id="${CSS.escape(id)}"]`);
  }

  permit(id) {
    const { s } = this;
    if (id === s.perm) return this.set({ permAsk: null });
    if (id === 'yolo' && !s.trusted) return this.set({ permAsk: 'yolo', confirm: 'yolo' }, '[data-act=cancel]');
    this.set({ perm: id, permAsk: null, confirm: null, log: [`Permissions: ${permission(id).label}`, ...s.log] });
  }

  answer(yes) {
    const { confirm } = this.s;
    if (confirm === 'yolo') {
      this.set({ confirm: null });
      if (yes) {
        this.s.trusted = true;
        this.permit('yolo');
      } else this.set({ permAsk: null, log: ['Unattended cancelled: nothing sent', ...this.s.log] });
      return this.focus('.perm .track');
    }
    if (!yes)
      return this.set(
        { confirm: null, ask: null, sweep: null, log: ['Cancelled: nothing sent', ...this.s.log] },
        confirm.back,
      );
    if (this.host.querySelector('[data-act=suppress]').checked) this.s.quiet = true;
    this.apply(confirm.next, confirm.back);
  }

  // ── sliders ──
  stops(kind) {
    return kind === 'perm' ? PERMISSIONS.map((mode) => mode.id) : current(this.s).efforts;
  }
  commit(kind, id) {
    if (kind === 'perm') this.permit(id);
    else this.change({ effort: id }, '[data-slider=effort] .track');
  }
  place(event) {
    const box = this.drag.track.getBoundingClientRect();
    return Math.min(Math.max((event.clientX - box.left - 14) / (box.width - 28), 0), 1);
  }
  pointerdown(event) {
    const step = event.target.closest('.step');
    if (!step || !event.target.closest('.track,.names') || ['locked', 'off'].includes(step.dataset.look)) return;
    event.preventDefault();
    this.drag = { kind: step.dataset.slider, track: step.querySelector('.track'), id: event.pointerId };
    step.setPointerCapture(event.pointerId);
    this.drag.track.focus({ preventScroll: true });
    this.slide(event);
  }
  slide(event) {
    const p = this.place(event);
    this.set(this.drag.kind === 'perm' ? { permDrag: p, permAsk: null } : { drag: p, ask: null });
  }
  pointermove(event) {
    if (this.drag) this.slide(event);
  }
  pointerup(event) {
    if (!this.drag) return;
    const { kind } = this.drag;
    const stops = this.stops(kind);
    const id = stops[Math.round(this.place(event) * (stops.length - 1))];
    this.drag = null;
    this.s.drag = this.s.permDrag = null;
    if (kind === 'effort') this.s.ask = id;
    this.commit(kind, id);
  }
  pointercancel() {
    this.drag = null;
    this.set({ drag: null, permDrag: null });
  }
  focusout(event) {
    const { s } = this;
    if (this.drag || s.confirm || !event.target.matches?.('.track') || !event.relatedTarget) return;
    if (s.permAsk) this.commit('perm', s.permAsk);
    else if (s.ask) this.commit('effort', s.ask);
  }

  // ── pointer and keys ──
  pointerover(event) {
    if (this.drag || this.s.confirm || !this.s.open || this.s.sub) return;
    const target = event.target.closest('.row,.fold');
    const id = target?.dataset.k ?? null;
    const sweep = event.target.closest('[data-act=bar]')?.dataset.level ?? null;
    if (id === this.s.hi && sweep === (this.s.sweep ?? null)) return;
    const held = document.activeElement?.closest('.list');
    if (!id && held) return this.set({ sweep: null });
    this.set({ hi: id, sweep }, held && id && `[data-k="${CSS.escape(id)}"]`);
  }
  click(event) {
    const hit = event.target.closest('[data-act],[data-set]');
    if (this.s.sub && !this.s.confirm && !event.target.closest('.sub,[data-act=sub]'))
      this.set({ sub: null, permAsk: null });
    if (!hit)
      return this.s.open && !this.s.confirm && !event.target.closest('.pop') ? this.set({ open: null }) : undefined;
    const { act, id, level, set } = hit.dataset;
    if (set) return this.setup(set);
    const { s } = this;
    if (act === 'open') this.open(id);
    else if (act === 'sub') this.subMenu(id);
    else if (act === 'bar') this.pick(hit.closest('.row').dataset.id, level);
    else if (act === 'row') this.pick(id);
    else if (act === 'fold') this.fold(id);
    else if (act === 'tab') this.tab(id);
    else if (act === 'opt') this.change({ [id]: !s[id] }, `[data-k=${id}]`);
    else if (act === 'reset') this.change({ effort: null }, '[data-slider=effort] .track');
    else if (act === 'cancel') this.answer(false);
    else if (act === 'confirm') this.answer(true);
  }
  subMenu(id) {
    if (this.s.sub === id) return this.set({ sub: null, permAsk: null }, '[data-k=fperm]');
    this.set({ sub: id, hi: null, sweep: null }, '.sub .track');
  }
  fold(id, open = !this.s.folds[id]) {
    this.light(`fold:${id}`, { folds: { ...this.s.folds, [id]: open } });
  }
  /** The list keeps the height it opened with, so the glyphs stay under the pointer. */
  tab(id) {
    this.set({ browse: id, query: '', hi: null, sweep: null }, `.tabs [data-id=${id}]`);
    this.host.querySelector('.find input').value = '';
  }
  setup(key) {
    const { s } = this;
    if (key === 'restart') {
      this.s = { ...START };
      return this.set({});
    }
    const reset = key === 'proxy' && current(s).src === 'proxy' ? { model: START.model } : {};
    this.set({ [key]: !s[key], open: null, ...reset });
  }
  input(event) {
    if (!event.target.matches('.find input')) return;
    const query = event.target.value;
    this.s.query = query;
    this.set({ hi: query ? (stopsOf(this.s)[0] ?? null) : this.s.model, sweep: null });
  }
}
