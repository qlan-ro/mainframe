import { compareBody } from './compare.mjs';
import { narrowBody } from './narrow.mjs';
import { permissionStatesBody, stateBody } from './states.mjs';

const VIEW = ['icons.mjs', 'marks.mjs', 'catalog.mjs', 'slider.mjs', 'picker.mjs', 'composer.mjs'];
const STYLES = ['theme.css', 'menu.css', 'sliders.css', 'foot.css', 'composer.css', 'board.css'];

export const BOARDS = [
  {
    file: 'Proposal-ModelPicker-Compare',
    title: 'Model picker: today and proposed',
    width: 1708,
    height: 3294,
    styles: STYLES,
    body: compareBody(),
  },
  {
    file: 'Proposal-ModelPicker-Flow',
    title: 'Model picker: try it',
    width: 1240,
    height: 840,
    styles: [...STYLES, 'flow.css'],
    modules: [...VIEW, 'morph.mjs', 'interact.mjs', 'keys.mjs', 'flow.mjs'],
    script: `class Component extends DCLogic {
  constructor(props) { super(props); this.mount = (node) => { if (node && !node.picker) node.picker = new KeyedPicker(node, flowView); }; }
  renderVals() { return { mode: this.props.mode ?? 'light', mount: this.mount }; }
}`,
    body: `<h1>Model picker: try it</h1>
<p>Opens at the owner’s reference state. Use the pointer or the keyboard; the list on the right shows each change the app would send. Star, add, Cyber, dictation and voice are prototype only.</p>
<div class="flow" ref="{{ mount }}"></div>`,
  },
  {
    file: 'Proposal-ModelPicker-States',
    title: 'Model picker: model and effort states',
    width: 1836,
    height: 4121,
    styles: STYLES,
    body: stateBody(),
  },
  {
    file: 'Proposal-ModelPicker-Permissions',
    title: 'Model picker: permission states',
    width: 1576,
    height: 1612,
    styles: STYLES,
    body: permissionStatesBody(),
  },
  {
    file: 'Proposal-ModelPicker-Narrow',
    title: 'Model picker: narrow composer and mobile sheet',
    width: 2084,
    height: 1864,
    styles: [...STYLES, 'narrow.css', 'mobile.css'],
    body: narrowBody(),
  },
];
