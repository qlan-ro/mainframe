import { composer } from './composer.mjs';
import { currentModelMenu, currentPermissionMenu, todayComposer } from './current.mjs';
import { modelMenu } from './picker.mjs';
import { CHAT, START } from './interact.mjs';

const frame = (caption, height, body) =>
  `<div class="state" style="--w:760px"><p>${caption}</p><div class="frame" style="width:788px;height:${height}px">${body}</div></div>`;
const themed = (mode, body) => `<div class="mp themed" data-mode="${mode}">${body}</div>`;
const reference = (mode, caption) =>
  `<div class="state" style="--w:460px"><p>${caption}</p>${themed(mode, `<div class="ground">${modelMenu({ ...START, open: 'model' })}</div>`)}</div>`;

const NOTES = `<div class="notes">
<p><b>Prototype only.</b> The star (favourites), the add button, Cyber, dictation and the voice button come from the references. Nothing in Mainframe or the CLIs stands behind them.</p>
<p><b>Names.</b> The six rows are the reference’s own names, used as a prototype. Real rows come from each adapter’s model list.</p>
<p><b>Glyphs.</b> Codex, Claude, then models through the CLIProxyAPI proxy, which run on the Claude adapter. A search covers all three.</p>
<p><b>Footer.</b> Fast turns amber when on; Claude models put Ultracode and Adaptive beside it. Auto is the chat’s permission mode and opens the same slider as the composer’s left control.</p>
</div>`;

export const compareBody = () => `<h1>Model picker: today and proposed</h1>
<p>The proposal follows the owner’s reference menu and the ChatGPT composer layout. Composers are at real size.</p>
<h2>The reference state</h2>
<div class="grid">
${reference('dark', '<b>Dark, as the reference.</b> 412 × 430. Always dark, whatever the board’s mode.')}
${reference('light', '<b>Light.</b> The same state.')}
${NOTES}
</div>
<div class="grid" style="margin-top:32px">
<div class="state" style="--w:760px"><p><b>In the composer, dark.</b> Plus and permissions on the left; context ring, model and effort, dictation and voice on the right. The menu opens over the model.</p>${themed('dark', `<div class="frame" style="width:788px;height:560px">${composer({ ...START, open: 'model' })}</div>`)}</div>
<div class="state" style="--w:760px"><p><b>In the composer, light.</b> Closed.</p>${themed('light', `<div class="frame" style="width:788px;height:128px">${composer(START)}</div>`)}</div>
</div>
<h2>Model and effort</h2>
<p class="lede">Same Claude chat: 17 models of its own, the proxy’s 24 behind the third glyph.</p>
<div class="grid lean">
${frame('<b>Today.</b> Model, then effort: two picks, two cache warnings mid-chat. Two of the five effort names are cut off.', 862, todayComposer({ ...CHAT, open: 'model' }, currentModelMenu()))}
${frame('<b>Proposed.</b> Hover a row and click a bar: model and effort in one pick. The slider tunes the model in use.', 862, composer({ ...CHAT, open: 'model', hi: 'sonnet-5-5', sweep: 'max' }))}
</div>
<h2>Permissions</h2>
<div class="grid lean">
${frame('<b>Today.</b> Four rows.', 300, todayComposer({ ...CHAT, open: 'perm' }, currentPermissionMenu()))}
${frame('<b>Proposed.</b> One slider, least to most permissive, from the composer’s left control.', 300, composer({ ...CHAT, open: 'perm' }))}
</div>
<h2>Where permissions live</h2>
<div class="grid lean">
<div class="state"><p><b>The menu’s Auto chip, open.</b> The same slider, over the menu.</p>${modelMenu({ ...START, open: 'model', sub: 'perm' })}</div>
<div class="notes"><p><b>Recommended: the composer’s left control stays their home.</b></p><p>The mode stays readable without opening anything, Unattended above all.</p><p>Permissions change while a turn runs. The model is locked then.</p><p>⇧⇥ and the plan status belong to that control.</p><p>The footer chip shows the same mode and opens the same slider, so changing model and mode is one trip.</p><p>Below 400 px the composer folds both into one chip, and the slider moves into the menu.</p></div>
</div>`;
