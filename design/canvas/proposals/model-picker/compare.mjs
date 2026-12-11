import { composer } from './composer.mjs';
import { currentModelMenu, currentPermissionMenu } from './current.mjs';
import { modelMenu } from './picker.mjs';
import { START } from './interact.mjs';

const frame = (caption, height, body) =>
  `<div class="state" style="--w:760px"><p>${caption}</p><div class="frame" style="width:788px;height:${height}px">${body}</div></div>`;
const chat = { ...START, proxy: true };

export const compareBody = () => `<h1>Model picker: today and proposed</h1>
<p>Same chat, same 41 Claude models (17 of its own, 24 from a model proxy), composer at real size.</p>
<h2>Model and effort</h2>
<div class="grid lean">
${frame('<b>Today.</b> Model, then effort: two picks, two cache warnings mid-chat. Two of the five effort names are cut off.', 862, composer({ ...chat, open: 'model' }, currentModelMenu()))}
${frame('<b>Proposed.</b> Hover a row and click a bar: model and effort in one pick. The slider tunes the model in use.', 862, composer({ ...chat, open: 'model', hi: 'sonnet-5-5', sweep: 'max' }))}
</div>
<h2>Permissions</h2>
<div class="grid lean">
${frame('<b>Today.</b> Four rows.', 300, composer({ ...chat, open: 'perm' }, currentPermissionMenu()))}
${frame('<b>Proposed.</b> The same slider, least to most permissive. Still its own control in the composer.', 300, composer({ ...chat, open: 'perm' }))}
</div>
<h2>Where permissions live</h2>
<div class="grid lean">
<div class="state"><p><b>Alternative: inside the model menu.</b></p>${modelMenu({ ...chat, proxy: false, combined: true })}</div>
<div class="notes"><p><b>Recommended: keep the separate control.</b></p><p>The mode stays readable without opening anything, Unattended above all.</p><p>Permissions change while a turn runs. The model is locked then.</p><p>⇧⇥ and the plan status already belong to that control.</p><p>The alternative is not wasted: the narrow composer uses it.</p></div>
</div>`;
