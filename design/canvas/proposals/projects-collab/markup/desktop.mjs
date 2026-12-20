import { providerMark } from './provider.mjs';
import { icon } from './icons.mjs';

const tool = (ic, label, action, cls = '', attrs = '') => `<button type="button" class="icon-btn ${cls}" title="${label}" aria-label="${label}"${attrs} onClick="{{P.${action}}}">${icon(ic)}</button>`;
const sidebarToggle = () => tool('panel','Toggle sidebar','desktop.collapse','',' aria-expanded="{{P.desktop.expanded}}"');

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
<span class="grow"></span>
${tool('monitor','Account and workers','foot.on','connection {{P.foot.netCls}}')}
${tool('sun','Switch theme','desktop.theme')}
${tool('gear','Settings','foot.on')}
<button type="button" class="icon-btn acct {{P.foot.cls}}" onClick="{{P.foot.on}}" title="{{P.foot.label}}" aria-label="{{P.foot.label}}">
<sc-if value="{{P.acct.signedOut}}" hint-placeholder-val="{{true}}">${icon('account')}</sc-if>
<sc-if value="{{P.acct.signedIn}}" hint-placeholder-val="{{false}}"><span class="account-avatar" aria-hidden="true">{{P.initial}}</span></sc-if>
</button>
</div>`;
}

function sessionList() {
  const rows = (path) => `<sc-for list="{{${path}}}" as="se" hint-placeholder-count="2">
<sc-if value="{{se.heading}}" hint-placeholder-val="{{false}}"><p class="tree-heading">{{se.heading}}</p></sc-if>
<div class="tree-line">
<sc-if value="{{se.expandable}}" hint-placeholder-val="{{false}}"><button class="icon-btn" aria-label="Toggle delegated sessions" onClick="{{se.fold}}">{{se.folded}}</button></sc-if>
<button class="side-row session-row {{se.cls}} {{se.child}}" title="{{se.title}}" onClick="{{se.on}}">
<span class="tile session-letter">{{se.letter}}</span><span class="grow">{{se.title}}</span><sc-if value="{{se.active}}" hint-placeholder-val="{{false}}"><span class="dot {{se.dot}}"></span></sc-if>
<span class="side-meta">{{se.when}}</span></button></div></sc-for>`;
  return `<sc-if value="{{P.desktop.searching}}" hint-placeholder-val="{{false}}">
<input class="session-query" type="search" value="{{P.sessions.query}}" aria-label="Search session titles" placeholder="Search sessions…" onChange="{{P.sessions.filter}}"></sc-if>
<div class="tree-head"><span class="grow">Projects</span>${tool('filter','Filter projects','tree.filter')}${tool('plus','Add project','tree.add')}</div>
<sc-if value="{{P.tree.empty}}" hint-placeholder-val="{{false}}"><button class="side-row" onClick="{{P.tree.add}}">${icon('folder')}Create your first project</button></sc-if>
<sc-for list="{{P.tree.projects}}" as="pr" hint-placeholder-count="2"><div class="tree-block">
<div class="tree-line"><button class="side-row project-name {{pr.current}}" onClick="{{pr.open}}"><span class="tile">{{pr.letter}}</span><span class="grow">{{pr.name}}</span></button>
<button class="icon-btn" aria-label="{{pr.foldName}}" aria-expanded="{{pr.expanded}}" onClick="{{pr.toggle}}">{{pr.arrow}}</button></div>
<sc-if value="{{pr.expanded}}" hint-placeholder-val="{{true}}"><div class="tree-items">
<div class="tree-head"><span class="grow">Bots</span><button class="icon-btn" aria-label="New bot" title="New bot" onClick="{{pr.create}}">${icon('plus')}</button></div>
<button class="side-row" onClick="{{pr.open}}">${icon('sparkle')}<span class="grow">Coordinator</span></button>
<sc-for list="{{pr.bots}}" as="bt" hint-placeholder-count="1"><button class="side-row {{bt.current}}" onClick="{{bt.open}}">${icon('bot')}<span class="grow">{{bt.name}}</span><span class="side-meta">{{bt.hint}}</span></button></sc-for>
<div class="tree-head"><span class="grow">Sessions</span><span>{{pr.filterName}}</span><button class="icon-btn" aria-label="Group and filter sessions" title="Group and filter sessions" onClick="{{pr.filter}}">${icon('filter')}</button>
<button class="icon-btn" title="Start a session" aria-label="Start a session" onClick="{{pr.session}}">${icon('plus')}</button></div>
${rows('pr.rows')}<sc-if value="{{pr.none}}" hint-placeholder-val="{{false}}"><p class="side-empty">No sessions here</p></sc-if>
</div></sc-if></div></sc-for>
${rows('P.tree.loose')}`;
}

function usage() {
  const providers = [['Claude','claude','75','Weekly','2d 8h'],['Codex','openai','18','5-hour','3h 16m']];
  return `<div class="usage"><div class="quota-head"><button type="button" onClick="{{P.desktop.usageToggle}}" aria-expanded="{{P.desktop.usage}}">Usage ${icon('down','ic-s')}
<sc-if value="{{P.desktop.compactUsage}}" hint-placeholder-val="{{false}}"><span>Claude · Weekly 75%</span></sc-if></button>
<sc-if value="{{P.desktop.usage}}" hint-placeholder-val="{{true}}"><button type="button" title="Refresh usage" aria-label="Refresh usage" class="icon-btn" onClick="{{P.desktop.refresh}}">${icon('refresh')}</button></sc-if></div>
<sc-if value="{{P.desktop.usage}}" hint-placeholder-val="{{true}}">
${providers.map(([name,mark,percent,window,reset]) =>
`<details class="quota-details"><summary><span class="quota">${providerMark(mark)}<span>${name}</span><progress value="${percent}" max="100" aria-label="${name}"></progress><span>${percent}%</span></span>
<span class="quota-meta"><span>${window}</span><span>Resets in ${reset}</span></span></summary>
<div class="quota-meta"><span>${name === 'Claude' ? '5-hour' : 'Weekly'}</span><span>${name === 'Claude' ? '34%' : '12%'}</span></div></details>`).join('')}
</sc-if></div>`;
}

export function sidebar() {
  return `<aside class="mac-side" aria-label="Sidebar">
${titlebar()}
<div class="desktop-center">
${rail()}
<div class="history">
<div class="side-tools">${sidebarToggle()}</div>
<nav class="side-nav" aria-label="Sessions">
<button type="button" class="side-row {{P.navNew.cls}}" onClick="{{P.navNew.on}}">${icon('edit')}<span class="grow">New session</span>${icon('plus')}</button>
<button type="button" class="side-row {{P.navMyWork.cls}}" onClick="{{P.navMyWork.on}}">${icon('tasks')}My Work</button>
${sessionList()}
</nav>
${usage()}</div></div></aside>`;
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
