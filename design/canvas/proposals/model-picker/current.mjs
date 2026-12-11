// Today's menus, with the sizes the built ones measure on Chat-ComposerMenus.
import { EFFORTS, FEATURES, PERMISSIONS, providers } from './catalog.mjs';
import { icon } from './icons.mjs';

const item = (label, hint, on, tone = '') =>
  `<div class="now-item"><span><b class="${tone}">${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>${on ? icon('check', 16) : ''}</div>`;
const fold = (label) => `<div class="now-fold">${icon('chevron-right', 12)}${label}</div>`;

export function currentModelMenu() {
  const claude = providers(true)[0].models;
  const rows = claude.filter((model) => !model.older && !model.group);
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
