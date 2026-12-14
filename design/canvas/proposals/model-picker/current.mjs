// Today's menus, with the sizes the built ones measure on Chat-ComposerMenus.
import { EFFORTS, FEATURES, PERMISSIONS, providers } from './catalog.mjs';
import { effortWord, mismatch, permissionName, permissionTone } from './composer.mjs';
import { icon } from './icons.mjs';
import { current } from './picker.mjs';

const item = (label, hint, on, tone = '') =>
  `<div class="now-item"><span><b class="${tone}">${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${on ? icon('check', 16) : ''}</div>`;
const fold = (label) => `<div class="now-fold">${icon('chevron-right', 12)}${label}</div>`;

export function currentModelMenu() {
  const claude = providers(true).find((item) => item.id === 'claude').models;
  const rows = claude.filter((model) => !model.older);
  const opus = claude.find((model) => model.id === 'opus-5-5');
  return `<div class="pop now" style="width:250px"><div class="tabs"><button type="button" aria-selected="true"><i class="dot"></i>Claude</button><button type="button"><i class="dot" data-provider="codex"></i>Codex</button></div>
<div class="now-label">Claude models</div>
${rows.map((model) => item(model.label, model.id === 'default' && 'Use the model configured in Claude for this project. · default', model === opus)).join('')}
${fold('Older models')}${fold('CLIProxyAPI')}<hr><div class="now-label">Effort</div>
<div class="now-seg">${opus.efforts.map((id) => `<span class="${id === 'high' ? 'is-on' : ''}">${EFFORTS[id]}</span>`).join('')}</div>
${opus.features.map((key) => item(FEATURES[key].name)).join('')}
<p class="now-foot">Switching keeps this chat. The new provider gets its history with your next message.</p></div>`;
}

export const currentPermissionMenu = () =>
  `<div class="pop now" style="width:290px">${PERMISSIONS.map((mode) =>
    item(mode.label, mode.hint, mode.id === 'acceptEdits', mode.tone && 'is-warn'),
  ).join('')}</div>`;

/** Today's composer bar, for the baseline beside the proposal. */
export function todayComposer(s, menu) {
  const anchored = s.open === 'perm';
  const model = `<i class="dot" data-provider="claude"></i><span class="tx"><span>${current(s).label}</span><span class="sub"> ${effortWord(s)}</span></span>`;
  const controls = `<button type="button" class="tb" data-k="model" ${s.open === 'model' ? 'data-open' : ''}>${model}${icon('chevron-down', 12)}</button>
<span class="anchor" data-k="anchor">${anchored ? menu : ''}<button type="button" class="tb pm" data-k="perm" data-tone="${permissionTone(s)}" ${anchored ? 'data-open' : ''}>${icon('shield', 16)}<span>${permissionName(s)}</span>${mismatch(s)}${icon('chevron-down', 12)}</button></span>`;
  return `<div class="cmp is-today" style="width:${s.width ?? 740}px">${anchored ? '' : menu}
<div class="card"><textarea rows="1" placeholder="Reply to the agent…" aria-label="Message"></textarea>
<div class="bar"><button type="button" class="tb round" aria-label="Add">${icon('plus', 16)}</button>${controls}<span class="gap"></span><span class="ctx">38% context</span><button type="button" class="send" aria-label="Send">${icon('arrow-up', 16)}</button></div></div></div>`;
}
