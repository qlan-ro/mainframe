import { icon } from './icons.mjs';
import { diff, errorLine, field } from './parts.mjs';

const frame = (flag, title, body, wide = '') => `<sc-if value="{{P.dlg.${flag}}}" hint-placeholder-val="{{false}}">
<div class="dialog ${wide}" role="dialog" aria-modal="true" aria-label="${title}">
<div class="dialog-head"><h2>${title}</h2><button type="button" class="icon-btn" aria-label="Close" onClick="{{P.dlg.close}}">${icon('close')}</button></div>
${body}
</div>
</sc-if>`;

function signin() {
  return frame('signin', 'Sign in to Mainframe Cloud', `<p class="muted">{{P.dlg.si.reason}}</p>
<sc-if value="{{P.dlg.si.form}}" hint-placeholder-val="{{true}}">
${field({ id: 'si-email', label: 'Email', value: 'P.dlg.si.email', input: 'P.dlg.si.emailInput', type: 'email', hint: 'Fictional account. Nothing leaves this canvas.' })}
${errorLine('P.dlg.si.hasError', 'P.dlg.si.error')}
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.si.cancel}}">Cancel</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.si.start}}">Continue in browser</button></div>
</sc-if>
<sc-if value="{{P.dlg.si.waiting}}" hint-placeholder-val="{{false}}">
<p class="waiting" role="status"><span class="spin" aria-hidden="true"></span>Finish signing in in your browser. Simulated: this completes by itself.</p>
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.si.cancel}}">Cancel sign-in</button></div>
</sc-if>`);
}

function invite() {
  return frame('invite', 'Invite to {{P.dlg.inv.name}}', `<sc-if value="{{P.dlg.inv.form}}" hint-placeholder-val="{{true}}">
${field({ id: 'inv-email', label: 'Email', value: 'P.dlg.inv.email', input: 'P.dlg.inv.emailInput', type: 'email', hint: 'They need their own Mainframe Cloud account. Simulated, no email is sent.' })}
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.inv.cancel}}">Cancel</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.inv.next}}" disabled="{{P.dlg.inv.cantNext}}">Review what’s shared</button></div>
</sc-if>
<sc-if value="{{P.dlg.inv.review}}" hint-placeholder-val="{{false}}">
<sc-if value="{{P.dlg.inv.upgrade}}" hint-placeholder-val="{{true}}"><p class="banner banner-quiet">${icon('cloud')}<span>{{P.dlg.inv.name}} moves to Mainframe Cloud in place. It keeps its ID, tasks, links, artifacts and settings. Nothing is copied into a new project.</span></p></sc-if>
<p class="muted">{{P.dlg.inv.email}} will see this once they accept:</p>
<div class="review-grid">
<div class="review-col"><h3>${icon('eye')}Shared with members</h3><ul><sc-for list="{{P.dlg.inv.shared}}" as="x" hint-placeholder-count="3"><li>{{x}}</li></sc-for></ul></div>
<div class="review-col"><h3>${icon('lock')}Stays private to you</h3><ul><sc-for list="{{P.dlg.inv.private}}" as="x" hint-placeholder-count="3"><li>{{x}}</li></sc-for></ul></div>
</div>
${errorLine('P.dlg.inv.hasError', 'P.dlg.inv.error')}
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.inv.back}}">Back</button><span class="grow"></span><button type="button" class="btn" onClick="{{P.dlg.inv.cancel}}">Cancel</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.inv.confirm}}">{{P.dlg.inv.confirmLabel}}</button></div>
</sc-if>`, 'dialog-wide');
}

function remove() {
  return frame('remove', 'Remove {{P.dlg.rm.name}}?', `<p class="muted">{{P.dlg.rm.name}} loses access to {{P.dlg.rm.project}} right away, including sessions shared with them. Their private forks stay available. Drafts from shared versions are locked. If they’re offline, the change applies when they reconnect.</p>
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.rm.cancel}}">Cancel</button><button type="button" class="btn btn-danger" onClick="{{P.dlg.rm.confirm}}">Remove</button></div>`);
}

function publish() {
  return frame('publish', 'Publish {{P.dlg.pub.title}}', `<dl class="facts">
<dt>Version</dt><dd>{{P.dlg.pub.version}}</dd>
<dt>Changes</dt><dd class="tab-num">{{P.dlg.pub.changes}}</dd>
<dt>Who sees it</dt><dd>{{P.dlg.pub.audience}}</dd>
</dl>
<sc-if value="{{P.dlg.pub.first}}" hint-placeholder-val="{{true}}"><label class="field"><span class="field-label">Folder</span><select class="select select-folder" value="{{P.dlg.pub.folder}}" onChange="{{P.dlg.pub.setFolder}}"><sc-for list="{{P.dlg.pub.folders}}" as="fo" hint-placeholder-count="3"><option value="{{fo.value}}">{{fo.label}}</option></sc-for></select></label></sc-if>
<sc-if value="{{P.dlg.pub.later}}" hint-placeholder-val="{{false}}"><p class="meta">Folder: Shared › {{P.dlg.pub.folder}}</p></sc-if>
<sc-if value="{{P.dlg.pub.hasDiff}}" hint-placeholder-val="{{false}}">${diff('P.dlg.pub.diff')}</sc-if>
${field({ id: 'pub-note', label: 'What changed (optional)', value: 'P.dlg.pub.note', input: 'P.dlg.pub.noteInput', placeholder: 'Shown in the version history' })}
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.pub.cancel}}">Cancel</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.pub.confirm}}">{{P.dlg.pub.label}}</button></div>`, 'dialog-wide');
}

function share() {
  return frame('share', 'Share {{P.dlg.sh.title}}', `<div class="card card-warn"><p class="card-title">${icon('alert')}Viewers see the whole transcript</p><p class="muted">That includes all {{P.dlg.sh.count}} so far and anything private already quoted in them. They see replies as they arrive while {{P.dlg.sh.where}} is reachable. They can’t send, approve or stop. They can keep a private fork, even after you stop sharing.</p></div>
<details><summary>Review transcript</summary><p class="description">{{P.dlg.sh.preview}}</p></details>
<p class="field-label">Share with</p>
<div class="seg" role="group" aria-label="Share with">
<button type="button" class="seg-btn" aria-pressed="{{P.dlg.sh.project.sel}}" onClick="{{P.dlg.sh.project.on}}">Whole project</button>
<button type="button" class="seg-btn" aria-pressed="{{P.dlg.sh.person.sel}}" onClick="{{P.dlg.sh.person.on}}">{{P.dlg.sh.person.label}}</button>
</div>
<label class="check"><input type="checkbox" checked="{{P.dlg.sh.ack}}" onChange="{{P.dlg.sh.toggleAck}}">I checked the transcript and it’s fine to share</label>
${errorLine('P.dlg.sh.hasError', 'P.dlg.sh.error')}
<div class="dialog-actions"><button type="button" class="btn" onClick="{{P.dlg.sh.cancel}}">Cancel</button><button type="button" class="btn btn-primary" onClick="{{P.dlg.sh.confirm}}" disabled="{{P.dlg.sh.cant}}">Share read-only</button></div>`, 'dialog-wide');
}

export function dialogs(wizard) {
  return signin() + invite() + remove() + publish() + share() + wizard;
}
