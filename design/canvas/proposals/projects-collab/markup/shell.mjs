import { pocket } from './pocket.mjs';
import { panel } from './extra.mjs';
import { sidebar, tabs } from './desktop.mjs';
import { icon } from './icons.mjs';

const subRow = (key, label, ic) => `<button type="button" class="side-sub {{P.projects.sub.${key}.cls}}" onClick="{{P.projects.sub.${key}.on}}">${icon(ic)}<span class="grow">${label}</span></button>`;

function header() {
  return `<header class="main-head">
${tabs()}
<sc-if value="{{P.desktop.other}}" hint-placeholder-val="{{false}}">
<p class="crumbs"><sc-if value="{{P.hdr.hasCrumb}}" hint-placeholder-val="{{false}}"><span class="crumb">{{P.hdr.crumb}}</span><span class="crumb-sep" aria-hidden="true">/</span></sc-if><b>{{P.hdr.title}}</b></p>
<sc-if value="{{P.hdr.inProject}}" hint-placeholder-val="{{false}}">
<nav class="project-sections" aria-label="Project">
${subRow('project', 'Home', 'home')}${subRow('tasks', 'Tasks', 'tasks')}${subRow('artifacts', 'Artifacts', 'file')}${subRow('settings', 'Settings', 'gear')}
</nav></sc-if>
<div class="head-right">
<sc-if value="{{P.hdr.showBadge}}" hint-placeholder-val="{{false}}"><span class="chip">{{P.hdr.badge}}</span></sc-if>
<sc-if value="{{P.hdr.showMembers}}" hint-placeholder-val="{{false}}"><span class="faces" aria-label="Members"><sc-for list="{{P.hdr.members}}" as="mb" hint-placeholder-count="1"><span class="face" title="{{mb.title}}">{{mb.initial}}</span></sc-for></span></sc-if>
<sc-if value="{{P.hdr.showInvite}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.hdr.invite}}">${icon('user')}Invite</button></sc-if>
</div>
</sc-if></header>`;
}

function toasts() {
  return `<div class="toasts" aria-live="polite">
<sc-for list="{{P.toasts}}" as="tt" hint-placeholder-count="0">
<div class="toast" role="status"><span>{{tt.text}}</span><button type="button" class="icon-btn" aria-label="Dismiss" onClick="{{tt.close}}">${icon('close')}</button></div>
</sc-for>
</div>`;
}

export function windowMarkup(screens, dialogs) {
  return `<sc-if value="{{P.phone.desktop}}" hint-placeholder-val="{{true}}"><div class="mac {{P.desktop.compact}}" role="group" tabIndex="-1" onClick="{{P.activate}}" onKeyDown="{{P.escape}}" aria-label="{{P.person}}’s Mainframe window">
${sidebar()}
<div class="mac-main">
${header()}
<sc-if value="{{P.off.show}}" hint-placeholder-val="{{false}}"><p class="offline-bar" role="status">${icon('offline')}<span>{{P.off.text}}</span></p></sc-if>
<div class="main-body">
${screens}
</div>
${toasts()}
</div>
${panel()}
<sc-if value="{{P.dlg.open}}" hint-placeholder-val="{{false}}"><div class="scrim">${dialogs}</div></sc-if>
</div></sc-if>${pocket()}`;
}
