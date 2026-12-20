import { icon } from './icons.mjs';
import { composer, thread } from './parts.mjs';

const back = '<button type="button" class="phone-link" aria-label="Back" onClick="{{P.phone.back}}">‹ Back</button>';

function conversations() {
  return `<sc-if value="{{P.phone.list}}" hint-placeholder-val="{{true}}">
<header class="phone-bar"><h2>Pocket</h2><button class="phone-link" type="button" onClick="{{P.phone.manage}}">Workers · {{P.phone.count}}</button></header>
<div class="phone-scroll">
<sc-for list="{{P.phone.groups}}" as="pg" hint-placeholder-count="2">
<h3>{{pg.title}}</h3>
<sc-for list="{{pg.rows}}" as="pr" hint-placeholder-count="2">
<button class="phone-row" type="button" onClick="{{pr.open}}">
${icon('bubble')}<span class="grow">{{pr.label}}<small>{{pr.meta}}</small></span><span class="phone-status">{{pr.badge}}</span><span aria-hidden="true">›</span>
</button>
</sc-for></sc-for>
</div></sc-if>`;
}

function connections() {
  return `<sc-if value="{{P.phone.pickWorkers}}" hint-placeholder-val="{{false}}">
<header class="phone-bar">${back}<h2>Workers</h2></header>
<div class="phone-scroll">
<sc-for list="{{P.phone.workers}}" as="pw" hint-placeholder-count="2">
<button class="phone-row" type="button" onClick="{{pw.toggle}}">${icon('server')}
<span class="grow">{{pw.name}}<small>{{pw.kind}} · {{pw.state}}</small></span><span class="phone-link">{{pw.action}}</span></button>
</sc-for></div></sc-if>`;
}

function phoneThread() {
  return `<sc-if value="{{P.phone.chat}}" hint-placeholder-val="{{false}}">
<header class="phone-bar">${back}<div class="grow"><h2>{{P.phone.title}}</h2><small>{{P.phone.subtitle}}</small></div></header>
<sc-if value="{{P.phone.unavailable}}" hint-placeholder-val="{{false}}">
<div class="phone-away">${icon('offline')}<p>{{P.phone.reason}}</p><button class="phone-link" type="button" onClick="{{P.phone.manage}}">Workers</button></div>
</sc-if>
<sc-if value="{{P.phone.available}}" hint-placeholder-val="{{false}}">
${thread('P.phone.messages', { label: 'Conversation', busy: 'P.phone.busy', busyText: 'Replying…' })}
<sc-if value="{{P.phone.readOnly}}" hint-placeholder-val="{{false}}"><p class="phone-note">Read only · Shared with the project</p></sc-if>
<sc-if value="{{P.phone.shared}}" hint-placeholder-val="{{false}}"><p class="phone-note">Shared with the project</p></sc-if>
<sc-if value="{{P.phone.writable}}" hint-placeholder-val="{{true}}">
${composer({ id: 'pocket', label: 'Reply', value: 'P.phone.draft', input: 'P.phone.input', key: 'P.phone.key', send: 'P.phone.send',
    cant: 'P.phone.cant', placeholder: 'P.phone.placeholder', off: 'P.phone.off' })}
</sc-if></sc-if></sc-if>`;
}

export function pocket() {
  return `<sc-if value="{{P.phone.open}}" hint-placeholder-val="{{false}}">
<section class="mac pocket" tabIndex="-1" onKeyDown="{{P.escape}}" onClick="{{P.activate}}" aria-label="{{P.person}}’s Pocket">
${conversations()}${connections()}${phoneThread()}
</section></sc-if>`;
}
