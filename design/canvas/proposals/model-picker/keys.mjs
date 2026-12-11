import { carried, current, find, hasSearch, sections, stopsOf } from './picker.mjs';
import { permission } from './catalog.mjs';
import { Picker } from './interact.mjs';

const ANNOUNCE_MS = 1400;

/** Every path through the picker without a pointer. */
export class KeyedPicker extends Picker {
  keydown(event) {
    const { s } = this;
    const on = (selector) => event.target.closest(selector);
    const slider = on('[data-slider]')?.dataset.slider;
    const done =
      (event.key === 'Escape' && s.confirm && (this.answer(false), true)) ||
      (event.key === 'Tab' && s.confirm && this.trap(event)) ||
      (slider && this.slideKey(event, slider)) ||
      (event.key === 'Escape' && s.open && (s.sweep ? this.set({ sweep: null }) : this.close(), true)) ||
      (on('.list') && this.listKey(event)) ||
      (on('.find') && this.findKey(event)) ||
      (on('.tabs') && this.tabKey(event)) ||
      (on('textarea') && event.key === 'Tab' && event.shiftKey && this.cycle());
    if (done) event.preventDefault();
  }
  slideKey(event, kind) {
    const { s } = this;
    const key = kind === 'perm' ? 'permAsk' : 'ask';
    const stops = this.stops(kind);
    const value = kind === 'perm' ? s.perm : carried(s, s.adapter, current(s)).level;
    const here = stops.indexOf(s[key] ?? value);
    const to = {
      ArrowLeft: here - 1,
      ArrowDown: here - 1,
      ArrowRight: here + 1,
      ArrowUp: here + 1,
      Home: 0,
      End: stops.length - 1,
    }[event.key];
    const locked = kind === 'effort' && carried(s, s.adapter, current(s)).locked;
    if (to != null && !locked) {
      const next = stops[Math.min(Math.max(to, 0), stops.length - 1)];
      const same = next === value && (kind === 'perm' || s.effort != null);
      this.set({ [key]: same ? null : next });
    } else if (event.key === 'Enter' && s[key]) this.commit(kind, s[key]);
    else if (event.key === 'Escape' && s[key]) this.set({ [key]: null });
    else return false;
    return true;
  }
  trap() {
    const buttons = [...this.host.querySelectorAll('.dlg :is(button,input)')];
    buttons[(buttons.indexOf(document.activeElement) + 1) % buttons.length].focus();
    return true;
  }
  listKey(event) {
    const { s } = this;
    const stops = stopsOf(s);
    const here = stops.indexOf(s.hi);
    const to = { ArrowDown: here + 1, ArrowUp: here - 1, Home: 0, End: stops.length - 1 }[event.key];
    if (event.key === 'ArrowUp' && here === 0 && hasSearch(s)) return (this.focus('.find input'), true);
    if (to != null) return (this.light(stops[Math.min(Math.max(to, 0), stops.length - 1)]), true);
    const fold = s.hi?.startsWith('fold:') && s.hi.slice(5);
    const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const enter = event.key === 'Enter' || event.key === ' ';
    if (fold && (side || enter)) return (this.fold(fold, side ? side > 0 : undefined), true);
    if (side) return this.stepRow(side);
    if (enter) return (this.pick(s.hi, s.sweep), true);
    return this.jump(event);
  }
  stepRow(side) {
    const { s } = this;
    const adapter = s.browse ?? s.adapter;
    const model = find(s, adapter, s.hi);
    const { level, locked } = carried(s, adapter, model);
    if (locked || model.efforts.length < 2) return true;
    const at = model.efforts.indexOf(s.sweep ?? level) + side;
    this.set({ sweep: model.efforts[Math.min(Math.max(at, 0), model.efforts.length - 1)] });
    return true;
  }
  /** Letters go to the search field, or jump to a model where there is none. */
  jump(event) {
    if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return false;
    const input = this.host.querySelector('.find input');
    if (input) {
      input.focus();
      return false;
    }
    const names = sections(this.s).flatMap((section) => (section.open ? section.rows : []));
    const after = [...names.slice(names.findIndex((model) => model.id === this.s.hi) + 1), ...names];
    const hit = after.find((model) => model.label.toLowerCase().startsWith(event.key.toLowerCase()));
    if (hit) this.light(hit.id);
    return true;
  }
  findKey(event) {
    const { s } = this;
    if (event.key === 'ArrowDown') return (this.light(s.query ? stopsOf(s)[0] : (s.hi ?? s.model)), true);
    if (event.key === 'Enter' && s.query && s.hi) return (this.pick(s.hi), true);
    return false;
  }
  tabKey(event) {
    const side = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === 'ArrowDown') return (this.light(stopsOf(this.s)[0]), true);
    if (!side) return false;
    const tabs = [...this.host.querySelectorAll('.tabs button:not(:disabled)')];
    tabs[(tabs.indexOf(document.activeElement) + side + tabs.length) % tabs.length].focus();
    return true;
  }
  cycle() {
    const { s } = this;
    const perm = s.perm === 'default' ? 'acceptEdits' : 'default';
    this.set({
      perm,
      tip: `Permissions: ${permission(perm).label}${s.plan ? ', after the plan' : ''} · ⇧⇥ to switch`,
      log: [`Permissions: ${permission(perm).label}`, ...s.log],
    });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.set({ tip: null }), ANNOUNCE_MS);
    return true;
  }
}
