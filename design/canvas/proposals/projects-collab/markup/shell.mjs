import { icon } from './icons.mjs';

const subRow = (key, label, ic) => `<button type="button" class="side-row side-sub {{P.projects.sub.${key}.cls}}" onClick="{{P.projects.sub.${key}.on}}">${icon(ic)}<span class="grow">${label}</span></button>`;

function sidebar() {
  return `<aside class="mac-side" aria-label="Sidebar">
<div class="mac-lights" aria-hidden="true"><i></i><i></i><i></i></div>
<nav class="side-nav" aria-label="Navigation">
<button type="button" class="side-row {{P.navMyWork.cls}}" onClick="{{P.navMyWork.on}}">${icon('home')}<span class="grow">My Work</span></button>
<button type="button" class="side-row {{P.navNew.cls}}" onClick="{{P.navNew.on}}">${icon('plus')}<span class="grow">New session</span></button>
<p class="side-label">Projects</p>
<sc-if value="{{P.projects.inFieldnotes}}" hint-placeholder-val="{{true}}">
<button type="button" class="side-row {{P.projects.fn.cls}}" onClick="{{P.projects.fn.on}}"><span class="tile" aria-hidden="true">F</span><span class="grow">Fieldnotes</span><span class="side-badge">{{P.projects.fn.badge}}</span></button>
<div class="side-subs" aria-label="Fieldnotes">
${subRow('project', 'Home', 'home')}
${subRow('tasks', 'Tasks', 'tasks')}
${subRow('artifacts', 'Artifacts', 'file')}
${subRow('settings', 'Settings', 'gear')}
</div>
</sc-if>
<sc-for list="{{P.projects.list}}" as="pr" hint-placeholder-count="1">
<button type="button" class="side-row {{pr.cls}}" onClick="{{pr.on}}"><span class="tile" aria-hidden="true">{{pr.letter}}</span><span class="grow">{{pr.name}}</span><span class="side-badge">{{pr.badge}}</span></button>
</sc-for>
<p class="side-label">Sessions</p>
<sc-for list="{{P.sessions.rows}}" as="se" hint-placeholder-count="0">
<button type="button" class="side-row {{se.cls}}" onClick="{{se.on}}"><span class="dot {{se.dot}}" aria-hidden="true"></span><span class="grow">{{se.title}}</span><span class="side-meta">{{se.where}}</span></button>
</sc-for>
<sc-if value="{{P.sessions.none}}" hint-placeholder-val="{{true}}"><p class="side-empty">No sessions yet</p></sc-if>
<sc-if value="{{P.sessions.hasShared}}" hint-placeholder-val="{{false}}">
<p class="side-label">Shared with you</p>
<sc-for list="{{P.sessions.shared}}" as="sh" hint-placeholder-count="1">
<button type="button" class="side-row {{sh.cls}}" onClick="{{sh.on}}">${icon('eye')}<span class="grow">{{sh.title}}</span><span class="side-meta">{{sh.owner}}</span></button>
</sc-for>
</sc-if>
</nav>
<div class="side-foot">
<button type="button" class="acct {{P.foot.cls}}" onClick="{{P.foot.on}}"><span class="avatar" aria-hidden="true">{{P.initial}}</span><span class="acct-text"><b>{{P.foot.label}}</b><small>{{P.foot.sub}}</small></span></button>
<p class="net {{P.foot.netCls}}" role="status"><span class="dot" aria-hidden="true"></span>{{P.foot.net}}</p>
</div>
</aside>`;
}

function header() {
  return `<header class="main-head">
<p class="crumbs"><sc-if value="{{P.hdr.hasCrumb}}" hint-placeholder-val="{{false}}"><span class="crumb">{{P.hdr.crumb}}</span><span class="crumb-sep" aria-hidden="true">/</span></sc-if><b>{{P.hdr.title}}</b></p>
<div class="head-right">
<sc-if value="{{P.hdr.showBadge}}" hint-placeholder-val="{{false}}"><span class="chip">{{P.hdr.badge}}</span></sc-if>
<sc-if value="{{P.hdr.showMembers}}" hint-placeholder-val="{{false}}"><span class="faces" aria-label="Members"><sc-for list="{{P.hdr.members}}" as="mb" hint-placeholder-count="1"><span class="face" title="{{mb.title}}">{{mb.initial}}</span></sc-for></span></sc-if>
<sc-if value="{{P.hdr.showInvite}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.hdr.invite}}">${icon('user')}Invite</button></sc-if>
</div>
</header>`;
}

function toasts() {
  return `<div class="toasts" aria-live="polite">
<sc-for list="{{P.toasts}}" as="tt" hint-placeholder-count="0">
<div class="toast" role="status"><span>{{tt.text}}</span><button type="button" class="icon-btn" aria-label="Dismiss" onClick="{{tt.close}}">${icon('close')}</button></div>
</sc-for>
</div>`;
}

export function windowMarkup(screens, dialogs) {
  return `<div class="mac" role="group" aria-label="{{P.person}}’s Mainframe window">
${sidebar()}
<div class="mac-main">
${header()}
<sc-if value="{{P.off.show}}" hint-placeholder-val="{{false}}"><p class="offline-bar" role="status">${icon('offline')}<span>{{P.off.text}}</span></p></sc-if>
<div class="main-body">
${screens}
</div>
${toasts()}
<sc-if value="{{P.dlg.open}}" hint-placeholder-val="{{false}}"><div class="scrim">${dialogs}</div></sc-if>
</div>
</div>`;
}
