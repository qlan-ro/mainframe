import { mentionField } from './mention.mjs';
import { icon } from './icons.mjs';
import { providerMark } from './provider.mjs';

const when = (key, body) => `<sc-if value="{{P.compose.${key}}}" hint-placeholder-val="{{false}}">${body}</sc-if>`;

function modelPicker() {
  return when('modelOpen', `<div class="flyout model-sheet" role="dialog" aria-label="Model and effort">
<label class="model-search">${icon('search')}<input type="search" aria-label="Search models" placeholder="Search models…" value="{{P.compose.query}}" onChange="{{P.compose.filter}}"></label>
<div class="providers">
<button type="button" class="quiet" title="Claude Code" aria-label="Claude Code" aria-pressed="{{P.compose.isClaude}}" onClick="{{P.compose.claude}}">${providerMark('claude')}</button>
<button type="button" class="quiet" title="Codex" aria-label="Codex" aria-pressed="{{P.compose.isCodex}}" onClick="{{P.compose.codex}}">${providerMark('openai')}</button>
</div>
<div class="model-rows">
<sc-for list="{{P.compose.models}}" as="model" hint-placeholder-count="2">
<button class="menu-line" type="button" aria-pressed="{{model.selected}}" onClick="{{model.set}}">{{model.name}}${icon('check')}</button>
</sc-for>${when('noModels','<p class="muted">No matching models</p>')}</div>
<div class="effort"><b>{{P.compose.name}}</b><span>Reasoning effort</span>
<div class="levels"><sc-for list="{{P.compose.efforts}}" as="lev" hint-placeholder-count="3">
<button type="button" aria-pressed="{{lev.selected}}" onClick="{{lev.set}}">{{lev.label}}</button>
</sc-for></div></div>
<div class="picker-end"><button class="quiet" type="button" onClick="{{P.compose.togglePermissions}}">${icon('shield')}{{P.compose.permission}}</button>
<button class="quiet" type="button" onClick="{{P.compose.close}}">Done</button></div>
</div>`);
}

function menus() {
  return when('overlay','<button type="button" class="dismiss-picker" aria-label="Dismiss menu" onClick="{{P.compose.close}}"></button>') +
    modelPicker() + when('fileMenu', `<div class="flyout permission-sheet" role="group" aria-label="Example files">
<sc-for list="{{P.compose.examples}}" as="sample" hint-placeholder-count="2">
<button class="menu-line" type="button" onClick="{{sample.choose}}">${icon('file')}{{sample.name}}</button>
</sc-for></div>`) + when('permissionsOpen', `<div class="flyout permission-sheet" role="group" aria-label="Permissions">
<sc-for list="{{P.compose.permissions}}" as="perm" hint-placeholder-count="2">
<button class="menu-line" type="button" aria-pressed="{{perm.selected}}" onClick="{{perm.set}}">{{perm.label}}${icon('check')}</button>
</sc-for></div>`) + when('contextOpen', `<div class="flyout context-sheet"><b>Context</b><span>{{P.compose.context}} used</span>
<progress max="100" value="{{P.compose.percent}}"></progress></div>`);
}

function toolbar(id, foot) {
  const attach = `<button type="button" class="quiet attach" title="Attach file" aria-label="Attach file" onClick="{{P.compose.${id === 'pocket' ? 'toggleFile' : 'add'}}}">${icon('plus')}</button>`;
  const add = id === 'coord' ? foot : id === 'pocket' ? when('canAttach', attach) : attach;
  return `${add}
<button class="{{P.compose.permissionCls}}" aria-label="{{P.compose.permission}}" type="button" onClick="{{P.compose.togglePermissions}}"><span>{{P.compose.permission}}</span>${icon('shield')}</button>
<span class="grow"></span>
<button class="quiet context-ctrl" type="button" title="{{P.compose.contextLabel}}" aria-label="{{P.compose.contextLabel}}" onClick="{{P.compose.toggleContext}}">
<svg class="context-ring" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7"/><circle cx="9" cy="9" r="7" pathLength="100" stroke-dasharray="{{P.compose.arc}}"/></svg>
</button>
<button class="quiet model-ctrl" type="button" title="{{P.compose.host}}" aria-label="Choose model" onClick="{{P.compose.toggleModel}}"><span>{{P.compose.name}}</span><small>{{P.compose.effort}}</small></button>`;
}

export function composer({ id, label, value, input, key, send, cant, placeholder, off, chips, foot, strip = '' }) {
  const hints = chips ? `<div class="chips" aria-label="Suggestions"><sc-for list="{{${chips}}}" as="ch" hint-placeholder-count="2"><button type="button" class="chip-btn" onClick="{{ch.run}}" disabled="{{${off}}}">{{ch.label}}</button></sc-for></div>` : '';
  const sendButton = `<button type="button" class="send" aria-label="Send" onClick="{{${send}}}" disabled="{{${cant}}}">${icon('send')}</button>`;
  const slot = id === 'sess' ? when('stopping', '<button type="button" class="send halt" title="Stop" aria-label="Stop" onClick="{{P.compose.stop}}"></button>') + when('sending', sendButton) : sendButton;
  return `<div class="composer">
${hints}${strip}
<div class="composer-card">
${menus() + when('hasFile', `<button type="button" class="file-tag" title="Remove attachment" onClick="{{P.compose.remove}}">${icon('file')}{{P.compose.attached}}${icon('close','ic-s')}</button>`)}
${id === 'coord' ? mentionField() : `<label class="sr" for="{{P.side}}-${id}">${label}</label>
<textarea id="{{P.side}}-${id}" rows="2" placeholder="{{${placeholder}}}" value="{{${value}}}" onChange="{{${input}}}" onKeyDown="{{${key}}}" disabled="{{${off}}}"></textarea>`}
<div class="composer-bar">${toolbar(id,foot)}${slot}</div>
</div></div>`;
}
