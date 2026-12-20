import { icon } from './icons.mjs';
import { errorLine, field } from './parts.mjs';

const option = (path, title, hint) => `<label class="target"><input type="radio" name="{{P.side}}-worker-kind" checked="{{${path}.sel}}" onChange="{{${path}.on}}" disabled="{{${path}.disabled}}"><span class="grow"><b>${title}</b><small class="meta block">${hint}</small></span></label>`;

function access() {
  return `<sc-if value="{{P.dlg.wz.access}}" hint-placeholder-val="{{true}}">
<div class="targets" role="group" aria-label="Who can use it">
${option('P.dlg.wz.personal', 'Personal worker', 'Only you, in any project. Uses your provider accounts.')}
${option('P.dlg.wz.project', 'Project worker', '{{P.dlg.wz.projectHint}}')}
</div>
</sc-if>`;
}

function server() {
  return `<sc-if value="{{P.dlg.wz.server}}" hint-placeholder-val="{{false}}">
<div class="targets" role="group" aria-label="Server">
<sc-for list="{{P.dlg.wz.servers}}" as="sv" hint-placeholder-count="2"><label class="target"><input type="radio" name="{{P.side}}-server" checked="{{sv.sel}}" onChange="{{sv.on}}">${icon('server')}<span class="grow"><b>{{sv.label}}</b><small class="meta block">{{sv.hint}}</small></span></label></sc-for>
</div>
<sc-if value="{{P.dlg.wz.isNew}}" hint-placeholder-val="{{false}}">
${field({ id: 'wz-host', label: 'Server address', value: 'P.dlg.wz.host', input: 'P.dlg.wz.hostInput', hint: 'Fictional host. No connection is made.' })}
<label class="check"><input type="checkbox" checked="{{P.dlg.wz.authOk}}" onChange="{{P.dlg.wz.toggleAuth}}">Allow Mainframe to install and start its daemon on this server with a one-time key</label>
</sc-if>
${field({ id: 'wz-name', label: 'Worker name', value: 'P.dlg.wz.name', input: 'P.dlg.wz.nameInput' })}
</sc-if>`;
}

function providers() {
  return `<sc-if value="{{P.dlg.wz.providers}}" hint-placeholder-val="{{false}}">
<p class="muted">Mainframe installs each provider’s CLI on the worker, then you sign in through the provider’s own flow.</p>
<label class="check"><input type="checkbox" checked="{{P.dlg.wz.claude}}" onChange="{{P.dlg.wz.toggleClaude}}">Claude Code</label>
<label class="check"><input type="checkbox" checked="{{P.dlg.wz.codex}}" onChange="{{P.dlg.wz.toggleCodex}}">Codex</label>
</sc-if>`;
}

function setup() {
  return `<sc-if value="{{P.dlg.wz.setup}}" hint-placeholder-val="{{false}}">
<ol class="steps" aria-label="Setup progress"><sc-for list="{{P.dlg.wz.progress}}" as="st" hint-placeholder-count="5"><li class="{{st.cls}}"><span class="step-mark" aria-hidden="true"></span><span class="grow">{{st.label}}</span><span class="meta">{{st.state}}</span></li></sc-for></ol>
<sc-if value="{{P.dlg.wz.authOpen}}" hint-placeholder-val="{{false}}">
<div class="auth-list">
<sc-for list="{{P.dlg.wz.auth}}" as="au" hint-placeholder-count="2">
<div class="list-row"><span class="grow"><b>{{au.label}}</b><small class="meta block">{{au.state}} · {{au.code}}</small></span>
<sc-if value="{{au.waiting}}" hint-placeholder-val="{{false}}"><span class="spin" aria-hidden="true"></span></sc-if>
<sc-if value="{{au.canSkip}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-small" onClick="{{au.skip}}">Skip for now</button></sc-if>
<sc-if value="{{au.canSignin}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-small btn-primary" onClick="{{au.signin}}">Sign in…</button></sc-if>
</div>
</sc-for>
</div>
</sc-if>
</sc-if>
<sc-if value="{{P.dlg.wz.done}}" hint-placeholder-val="{{false}}">
<div class="card"><p class="card-title">${icon('check')}{{P.dlg.wz.doneTitle}}</p><p class="muted">{{P.dlg.wz.doneText}}</p></div>
</sc-if>`;
}

export function wizard() {
  return `<sc-if value="{{P.dlg.worker}}" hint-placeholder-val="{{false}}">
<div class="dialog worker-setup" role="dialog" aria-modal="true" aria-label="Add worker">
<div class="dialog-head"><div><h2>Add worker</h2><p class="meta">{{P.dlg.wz.stepText}}</p></div><button type="button" class="icon-btn" aria-label="Cancel setup" onClick="{{P.dlg.wz.cancel}}">${icon('close')}</button></div>
${access()}${server()}${providers()}${setup()}
${errorLine('P.dlg.wz.hasError', 'P.dlg.wz.error')}
<div class="dialog-actions">
<sc-if value="{{P.dlg.wz.canBack}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.dlg.wz.back}}">Back</button></sc-if>
<span class="grow"></span>
<sc-if value="{{P.dlg.wz.notDone}}" hint-placeholder-val="{{true}}"><button type="button" class="btn" onClick="{{P.dlg.wz.cancel}}">Cancel</button></sc-if>
<sc-if value="{{P.dlg.wz.failed}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-primary" onClick="{{P.dlg.wz.retry}}">Retry from this step</button></sc-if>
<sc-if value="{{P.dlg.wz.showNext}}" hint-placeholder-val="{{true}}"><button type="button" class="btn btn-primary" onClick="{{P.dlg.wz.next}}">{{P.dlg.wz.nextLabel}}</button></sc-if>
<sc-if value="{{P.dlg.wz.done}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.dlg.wz.finish}}">Done</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.wz.tryIt}}">Start a session on it</button></sc-if>
</div>
</div>
</sc-if>`;
}
