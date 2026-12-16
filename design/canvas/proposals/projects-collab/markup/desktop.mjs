import { icon } from './icons.mjs';

const tool = (ic, label, action, cls = '') => `<button type="button" class="icon-btn ${cls}" title="${label}" aria-label="${label}" onClick="{{P.${action}}}">${icon(ic)}</button>`;

function titlebar() {
  return `<div class="desktop-title">
<div class="mac-lights" aria-hidden="true"><i></i><i></i><i></i></div>
<button type="button" class="view-mode {{P.desktop.chatCls}}" onClick="{{P.desktop.chat}}">Chat</button>
<button type="button" class="view-mode {{P.desktop.workspaceCls}}" onClick="{{P.desktop.workspace}}">Workspace</button>
<span class="grow"></span>${tool('search','Search sessions','desktop.search')}
</div>`;
}

function rail() {
  return `<div class="desktop-rail">
${tool('bubble','Chat','desktop.chat','{{P.desktop.chatCls}}')}
${tool('board','My Work','navMyWork.on','{{P.navMyWork.cls}}')}
${tool('bolt','Workers','foot.on')}
${tool('search','Search sessions','desktop.search')}
<span class="grow"></span>
${tool('monitor','Account and workers','foot.on','connection {{P.foot.netCls}}')}
${tool('gear','Settings','foot.on','{{P.foot.cls}}')}
</div>`;
}

function sessionList() {
  return `<sc-if value="{{P.desktop.searching}}" hint-placeholder-val="{{false}}">
<input class="session-query" type="search" value="{{P.sessions.query}}" aria-label="Search session titles" placeholder="Search sessions…" onChange="{{P.sessions.filter}}">
</sc-if>
<sc-for list="{{P.sessions.sections}}" as="section" hint-placeholder-count="3">
<p class="side-label">{{section.name}}</p>
<sc-for list="{{section.rows}}" as="se" hint-placeholder-count="2">
<button type="button" class="side-row session-row {{se.cls}}" title="{{se.title}}" onClick="{{se.on}}">
<span class="tile" title="{{se.project}}">{{se.letter}}</span><span class="grow">{{se.title}}</span>
<sc-if value="{{se.active}}" hint-placeholder-val="{{false}}"><span class="dot {{se.dot}}"></span></sc-if>
<span class="side-meta">{{se.when}}</span></button>
</sc-for></sc-for>
<sc-if value="{{P.sessions.none}}" hint-placeholder-val="{{false}}"><p class="side-empty">No matching sessions</p></sc-if>`;
}

function usage() {
  return `<div class="usage"><button type="button" onClick="{{P.desktop.usageToggle}}" aria-expanded="{{P.desktop.usage}}">Usage ${icon('down','ic-s')}
<sc-if value="{{P.desktop.compactUsage}}" hint-placeholder-val="{{false}}"><span>Claude · Weekly 75%</span></sc-if></button>
<sc-if value="{{P.desktop.usage}}" hint-placeholder-val="{{true}}">
${[['Claude','75','Weekly','2d 8h'],['Codex','18','5-hour','3h 16m']].map(([provider,percent,window,reset]) =>
`<div class="quota"><span>${provider}</span><progress value="${percent}" max="100" aria-label="${provider}"></progress><span>${percent}%</span></div>
<div class="quota-meta"><span>${window}</span><span>Resets in ${reset}</span></div>`).join('')}
</sc-if></div>`;
}

export function sidebar() {
  return `<aside class="mac-side" aria-label="Sidebar">
${titlebar()}
<div class="desktop-center">
${rail()}
<div class="history">
<div class="side-tools">${tool('panel','Toggle sidebar','desktop.collapse')}</div>
<nav class="side-nav" aria-label="Sessions">
<button type="button" class="side-row {{P.navNew.cls}}" onClick="{{P.navNew.on}}">${icon('edit')}<span class="grow">New session</span>${icon('plus')}</button>
<button type="button" class="side-row project-switch side-sub" onClick="{{P.projects.active.on}}">
<span class="project-mark">{{P.projects.active.letter}}</span><span class="grow">{{P.projects.active.name}}<small>{{P.projects.active.subtitle}}</small></span>${icon('home')}
</button>
<sc-if value="{{P.projects.both}}" hint-placeholder-val="{{false}}">
<sc-for list="{{P.projects.list}}" as="pr" hint-placeholder-count="1"><button type="button" class="side-row" onClick="{{pr.on}}"><span class="tile">{{pr.letter}}</span>{{pr.name}}</button></sc-for>
</sc-if>
${sessionList()}
</nav>
<div class="account-row">
<button type="button" class="side-row {{P.navMyWork.cls}}" onClick="{{P.navMyWork.on}}">${icon('tasks')}My Work</button>
<button type="button" class="acct {{P.foot.cls}}" onClick="{{P.foot.on}}" title="{{P.desktop.account}}">${icon('cloud')}<span>{{P.desktop.account}}</span><span class="sr">{{P.foot.label}}</span></button>
</div></div></div>${usage()}</aside>`;
}

export function tabs() {
  return `<sc-if value="{{P.desktop.session}}" hint-placeholder-val="{{true}}">
<div class="session-tabs">
<sc-for list="{{P.sessions.tabs}}" as="tab" hint-placeholder-count="2">
<div class="session-tab {{tab.cls}}"><button type="button" class="tab-title" onClick="{{tab.on}}"><span class="dot"></span><span class="grow">{{tab.title}}</span></button>
<button type="button" class="tab-close" aria-label="{{tab.closeLabel}}" onClick="{{tab.close}}">${icon('close','ic-s')}</button></div>
</sc-for>
${tool('plus','New session','navNew.on')}</div>
${tool('info','Session details','desktop.info','info-btn')}
</sc-if>`;
}

export function localProject() {
  return `<sc-if value="{{P.desktop.local}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full"><div class="pane-head"><h2>{{P.desktop.localName}}</h2><span class="meta">Local project</span></div>
<p class="field-label">Sessions on this Mac</p>
<sc-for list="{{P.desktop.localChats}}" as="lc" hint-placeholder-count="2">
<button type="button" class="side-row" onClick="{{lc.on}}">${icon('bubble')}<span class="grow">{{lc.title}}</span>{{lc.when}}</button></sc-for>
</section></sc-if>`;
}
