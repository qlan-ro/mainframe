import { actions } from './extra.mjs';
import { icon } from './icons.mjs';

function workerCard(list, emptyText, emptyFlag) {
  return `<sc-for list="{{${list}}}" as="wk" hint-placeholder-count="1">
<div class="card worker">
<div class="worker-head">${icon('server')}<div class="grow"><p class="card-title">{{wk.name}}</p><p class="meta">{{wk.kind}} · {{wk.server}} · {{wk.sessions}}</p></div><span class="{{wk.statusCls}}">{{wk.status}}</span></div>
<div class="prov-row"><sc-for list="{{wk.providers}}" as="pv" hint-placeholder-count="2"><span class="{{pv.cls}}">{{pv.label}} · {{pv.state}}<sc-if value="{{pv.needs}}" hint-placeholder-val="{{false}}"><button type="button" class="link-btn" onClick="{{pv.signin}}">Sign in</button></sc-if></span></sc-for></div>
${actions('wk.actions')}
<sc-if value="{{wk.incomplete}}" hint-placeholder-val="{{false}}"><div class="row-actions"><button type="button" class="btn" onClick="{{wk.resume}}">Resume setup</button></div></sc-if>
</div>
</sc-for>
<sc-if value="{{${emptyFlag}}}" hint-placeholder-val="{{true}}"><p class="empty">${emptyText}</p></sc-if>`;
}

const tab = (k, label) => `<button type="button" role="tab" class="tab {{P.set.tabs.${k}.cls}}" aria-selected="{{P.set.tabs.${k}.sel}}" onClick="{{P.set.tabs.${k}.on}}">${label}</button>`;

function members() {
  return `<sc-if value="{{P.set.t.members}}" hint-placeholder-val="{{true}}">
<sc-if value="{{P.set.isLocal}}" hint-placeholder-val="{{false}}"><p class="banner banner-quiet">${icon('cloud')}<span>{{P.set.localNote}}</span></p></sc-if>
<sc-if value="{{P.set.hasOwnerNote}}" hint-placeholder-val="{{false}}"><p class="muted">{{P.set.ownerNote}}</p></sc-if>
<div class="card">
<sc-for list="{{P.set.members}}" as="mb" hint-placeholder-count="1"><div class="list-row"><span class="avatar" aria-hidden="true">{{mb.initial}}</span><span class="grow"><b>{{mb.name}}{{mb.you}}</b><small class="meta block">{{mb.email}}</small></span><span class="meta">{{mb.role}}</span><sc-if value="{{mb.canRemove}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-small btn-danger" onClick="{{mb.remove}}">Remove…</button></sc-if></div></sc-for>
<sc-for list="{{P.set.invites}}" as="iv" hint-placeholder-count="0"><div class="list-row"><span class="avatar avatar-ghost" aria-hidden="true">?</span><span class="grow"><b>{{iv.email}}</b><small class="meta block">Invitation pending · {{iv.since}} · can’t see anything yet</small></span><button type="button" class="btn btn-small" onClick="{{iv.revoke}}">Cancel invitation</button></div></sc-for>
</div>
<sc-if value="{{P.set.canInvite}}" hint-placeholder-val="{{true}}"><div class="row-actions"><button type="button" class="btn btn-primary" onClick="{{P.set.invite}}">${icon('user')}Invite people…</button></div></sc-if>
</sc-if>`;
}

function workers() {
  return `<sc-if value="{{P.set.t.workers}}" hint-placeholder-val="{{false}}">
<p class="muted">{{P.set.workerNote}}</p>
<div class="card worker"><div class="worker-head">${icon('server')}<div class="grow"><p class="card-title">This Mac</p><p class="meta">Built-in worker · {{P.mac}} · your own sessions only</p></div><span class="chip chip-ok">Ready</span></div></div>
${workerCard('P.set.workers', 'No project workers yet.', 'P.set.noWorkers')}
<div class="row-actions"><button type="button" class="btn btn-primary" onClick="{{P.set.addWorker}}" disabled="{{P.set.cantAddWorker}}">${icon('plus')}Add project worker…</button></div>
</sc-if>`;
}

function homePicker(label, path) {
  return `<label class="home-picker"><span>${label}</span>
<select class="select" aria-label="${label}" value="{{${path}.value}}" disabled="{{${path}.locked}}" onChange="{{${path}.select}}">
<sc-for list="{{${path}.choices}}" as="choice" hint-placeholder-count="2"><option value="{{choice.value}}">{{choice.label}}</option></sc-for>
</select></label>`;
}

function bots() {
  return `<sc-if value="{{P.set.t.bots}}" hint-placeholder-val="{{false}}">
<div class="card"><div class="worker-head">${icon('bot')}<div class="grow"><p class="card-title">{{P.set.botName}} · project coordinator</p><p class="meta">{{P.set.botText}}</p></div></div></div>
<div class="card"><h3>My bot workers</h3>
${homePicker('Coordinator', 'P.set.coordinatorHome')}
<sc-for list="{{P.set.privateBots}}" as="pb" hint-placeholder-count="1">${homePicker('{{pb.label}}', 'pb.home')}</sc-for>
<p class="hint">A conversation stays on its worker after the first message.</p></div>
${actions('P.set.extras')}
<sc-if value="{{P.set.hasTemplates}}" hint-placeholder-val="{{false}}"><h3>Project templates</h3>${actions('P.set.templates')}</sc-if>
<div class="home-picker"><span>Delegation</span><div class="seg" role="group" aria-label="Delegation">
<sc-for list="{{P.set.modes}}" as="dm" hint-placeholder-count="2"><button type="button" class="seg-btn" aria-pressed="{{dm.active}}" onClick="{{dm.choose}}">{{dm.name}}</button></sc-for>
</div></div>
</sc-if>`;
}

export function settings() {
  return `<sc-if value="{{P.r.settings}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full prefs" aria-label="Project settings">
<div class="pane-head"><h2 class="grow">Project settings</h2><button type="button" class="btn" onClick="{{P.set.instructions}}">Project instructions…</button><button type="button" class="btn" onClick="{{P.set.folders}}">Project folders…</button><button type="button" class="btn" onClick="{{P.set.memory}}">Private memory…</button></div>
<div class="tabs" role="tablist" aria-label="Settings sections">${tab('members', 'Members')}${tab('workers', 'Workers')}${tab('bots', 'Bots')}</div>
<div class="tab-body">${members()}<sc-if value="{{P.set.t.members}}" hint-placeholder-val="{{false}}">${actions('P.set.membership')}</sc-if>${workers()}${bots()}</div>
</section>
</sc-if>`;
}

export function account() {
  return `<sc-if value="{{P.r.account}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full prefs" aria-label="Account and workers">
<h2>Account and workers</h2>
<div class="card">
<sc-if value="{{P.acct.signedIn}}" hint-placeholder-val="{{false}}"><div class="worker-head">${icon('cloud')}<div class="grow"><p class="card-title">Mainframe Cloud</p><p class="meta">{{P.acct.email}}</p></div><span class="chip chip-ok">Signed in</span><button class="btn" onClick="{{P.acct.signout}}">Sign out</button></div></sc-if>
<sc-if value="{{P.acct.signedOut}}" hint-placeholder-val="{{true}}"><div class="worker-head">${icon('cloud')}<div class="grow"><p class="card-title">Mainframe Cloud</p><p class="meta">You can use personal workers without an account. Sign in to share projects and use project workers.</p></div><button type="button" class="btn btn-primary" onClick="{{P.acct.signIn}}">Sign in…</button></div></sc-if>
</div>
<div class="pane-head pane-head-gap"><h2>Personal workers</h2><span class="meta">Only you can use them, in any project</span></div>
<div class="card"><h3>Private bots</h3>
${homePicker('Default personal worker', 'P.acct.defaultHome')}
${homePicker('Personal assistant', 'P.acct.assistantHome')}
<p class="hint">The default applies to new private bots. Existing conversations stay on their workers.</p></div>
<div class="card worker"><div class="worker-head">${icon('server')}<div class="grow"><p class="card-title">This Mac</p><p class="meta">Built-in worker · {{P.acct.mac}}</p></div><span class="chip chip-ok">Ready</span></div></div>
${workerCard('P.acct.workers', 'No remote personal workers.', 'P.acct.noWorkers')}
<sc-if value="{{P.acct.hasServers}}" hint-placeholder-val="{{false}}"><p class="meta">Your servers: <sc-for list="{{P.acct.servers}}" as="sv" hint-placeholder-count="1"><span class="mono file-chip">{{sv.host}} · {{sv.count}}</span></sc-for></p></sc-if>
<div class="row-actions"><button type="button" class="btn btn-primary" onClick="{{P.acct.addWorker}}">${icon('plus')}Add personal worker…</button></div>
</section>
</sc-if>`;
}

export function noProject() {
  return `<sc-if value="{{P.r.noProject}}" hint-placeholder-val="{{false}}">
<div class="empty-state"><span class="empty-icon">${icon('lock')}</span><h2>{{P.none.title}}</h2><p class="muted">{{P.none.text}}</p><div class="row-actions"><button type="button" class="btn" onClick="{{P.none.home}}">Go to My Work</button><sc-if value="{{P.none.canSignIn}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-primary" onClick="{{P.none.signIn}}">Sign in…</button></sc-if></div></div>
</sc-if>`;
}
