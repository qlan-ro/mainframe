import { icon } from './icons.mjs';

export function thread(list, { label, busy, busyText }) {
  return `<div class="thread" role="log" aria-label="${label}">
<div class="thread-inner">
${list === 'P.sess.messages' ? '<p class="chat-start">Beginning of conversation</p><p class="day-rule">{{P.sess.day}}</p>' : ''}
<sc-for list="{{${list}}}" as="mg" hint-placeholder-count="2">
<sc-if value="{{mg.note}}" hint-placeholder-val="{{false}}"><p class="msg-note">${icon('lock', 'ic-s')}<span>{{mg.text}}</span></p></sc-if>
<sc-if value="{{mg.me}}" hint-placeholder-val="{{false}}"><div class="msg-me"><span class="sr">You: </span>{{mg.text}}</div></sc-if>
<sc-if value="{{mg.quoted}}" hint-placeholder-val="{{false}}"><div class="msg-me msg-quoted"><small>{{mg.name}}</small>{{mg.text}}</div></sc-if>
<sc-if value="{{mg.agent}}" hint-placeholder-val="{{true}}"><div class="msg-agent">
<p class="msg-who"><b>{{mg.name}}</b><span>{{mg.time}}</span></p>
<sc-if value="{{mg.showTools}}" hint-placeholder-val="{{false}}">
<details class="tool-group"><summary>{{mg.summary}}${icon('down','ic-s')}</summary>
<sc-for list="{{mg.tools}}" as="tool" hint-placeholder-count="1"><div class="tool-step">{{tool}}</div></sc-for></details></sc-if>
<p class="msg-text">{{mg.text}}</p>
<sc-if value="{{mg.hasNote}}" hint-placeholder-val="{{false}}"><p class="msg-receipt">${icon('check', 'ic-s')}{{mg.noteText}}</p></sc-if>
<sc-if value="{{mg.hasActs}}" hint-placeholder-val="{{false}}"><div class="msg-acts"><sc-for list="{{mg.acts}}" as="ac" hint-placeholder-count="1"><button type="button" class="{{ac.cls}}" onClick="{{ac.run}}">{{ac.label}}</button></sc-for></div></sc-if>
</div></sc-if>
</sc-for>
${busy ? `<sc-if value="{{${busy}}}" hint-placeholder-val="{{false}}"><p class="msg-typing" role="status"><span class="spin" aria-hidden="true"></span>${busyText}</p></sc-if>` : ''}
</div>
</div>`;
}

export function composer({ id, label, value, input, key, send, cant, placeholder, off, chips, foot }) {
  const chipRow = chips
    ? `<div class="chips" aria-label="Suggestions"><sc-for list="{{${chips}}}" as="ch" hint-placeholder-count="2"><button type="button" class="chip-btn" onClick="{{ch.run}}" disabled="{{${off}}}">{{ch.label}}</button></sc-for></div>`
    : '';
  return `<div class="composer">
${chipRow}
<div class="composer-card">
<label class="sr" for="{{P.side}}-${id}">${label}</label>
<textarea id="{{P.side}}-${id}" rows="2" placeholder="{{${placeholder}}}" value="{{${value}}}" onChange="{{${input}}}" onKeyDown="{{${key}}}" disabled="{{${off}}}"></textarea>
<div class="composer-bar"><span class="composer-foot">${foot || ''}</span><button type="button" class="send" aria-label="Send" onClick="{{${send}}}" disabled="{{${cant}}}">${icon('send')}</button></div>
</div>
</div>`;
}

export function field({ id, label, value, input, placeholder = '', type = 'text', hint = '' }) {
  return `<div class="field"><label for="{{P.side}}-${id}">${label}</label><input id="{{P.side}}-${id}" type="${type}" value="{{${value}}}" onChange="{{${input}}}" placeholder="${placeholder}">${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
}

export function diff(list) {
  return `<div class="diff" role="group" aria-label="Changes"><sc-for list="{{${list}}}" as="dl" hint-placeholder-count="3"><div class="{{dl.cls}}"><span class="diff-sign" aria-hidden="true">{{dl.sign}}</span><span>{{dl.text}}</span></div></sc-for></div>`;
}

export function errorLine(flag, text) {
  return `<sc-if value="{{${flag}}}" hint-placeholder-val="{{false}}"><p class="form-error" role="alert">${icon('alert', 'ic-s')}<span>{{${text}}}</span></p></sc-if>`;
}
