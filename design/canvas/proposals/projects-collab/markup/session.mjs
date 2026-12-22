import { actions } from './extra.mjs';
import { icon } from './icons.mjs';
import { thread, composer } from './parts.mjs';

export function session() {
  return `<sc-if value="{{P.r.session}}" hint-placeholder-val="{{false}}">
<sc-if value="{{P.sess.ok}}" hint-placeholder-val="{{true}}">
<section class="pane pane-chat pane-full pane-session {{P.sess.transcriptClass}}" aria-label="Session">
<sc-if value="{{P.desktop.detail}}" hint-placeholder-val="{{false}}">
<aside class="session-detail"><header><h2>Session</h2><button class="icon-btn" aria-label="Close session details" onClick="{{P.desktop.info}}">${icon('close')}</button></header>
<section><h3>Activity</h3><div>${icon('activity')}{{P.sess.status}}</div></section>
<section><h3>{{P.sess.project}}</h3><div>${icon('bubble')}{{P.sess.kind}}</div><div>${icon('monitor')}{{P.sess.where}}</div><div>${icon('bot')}{{P.sess.provider}}</div></section>
<div class="row-actions">${actions('P.sess.actions')}
<sc-if value="{{P.sess.isShared}}" hint-placeholder-val="{{false}}"><span class="chip">${icon('eye', 'ic-s')}{{P.sess.sharedText}}</span><button type="button" class="btn" onClick="{{P.sess.revoke}}">Stop sharing</button></sc-if>
<sc-if value="{{P.sess.showShare}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.sess.share}}">${icon('share')}Share…</button></sc-if>
<sc-if value="{{P.sess.canFork}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-primary" onClick="{{P.sess.fork}}">${icon('branch')}Fork into my private session</button></sc-if>
</div></aside></sc-if>
<sc-if value="{{P.sess.readOnly}}" hint-placeholder-val="{{false}}"><p class="banner">${icon('eye')}<span>{{P.sess.viewerText}}</span></p></sc-if>
<sc-if value="{{P.sess.hasForks}}" hint-placeholder-val="{{false}}"><p class="banner banner-quiet">${icon('branch')}<span class="grow">You have a private fork of this session.</span><sc-for list="{{P.sess.forks}}" as="fk" hint-placeholder-count="1"><button type="button" class="btn btn-small" onClick="{{fk.on}}">Open {{fk.title}}</button></sc-for></p></sc-if>
<sc-if value="{{P.sess.unreachable}}" hint-placeholder-val="{{false}}"><div class="empty-state"><span class="empty-icon">${icon('offline')}</span><h3>Session unavailable</h3><p class="muted">{{P.sess.unreachableText}}</p></div></sc-if>
<sc-if value="{{P.sess.hasSteps}}" hint-placeholder-val="{{false}}"><ol class="steps" aria-label="Run progress"><sc-for list="{{P.sess.steps}}" as="st" hint-placeholder-count="3"><li class="{{st.cls}}"><span class="step-mark" aria-hidden="true"></span><span class="grow">{{st.label}}</span><span class="meta">{{st.state}}</span></li></sc-for></ol></sc-if>
<sc-if value="{{P.sess.reach}}" hint-placeholder-val="{{true}}">${thread('P.sess.messages', { label: 'Session transcript', busy: 'P.sess.busy', busyText: 'Working…' })}</sc-if>
<sc-if value="{{P.sess.composer}}" hint-placeholder-val="{{true}}">
${composer({ id: 'sess', label: 'Message this session', value: 'P.sess.draft', input: 'P.sess.input', key: 'P.sess.key', send: 'P.sess.send', cant: 'P.sess.cant', placeholder: 'P.sess.placeholder', off: 'P.sess.unreachable' })}
<div class="location-strip">${icon('monitor')}{{P.sess.location}} · <span class="mono">{{P.sess.folder}}</span></div>
</sc-if>
</section>
</sc-if>
<sc-if value="{{P.sess.gone}}" hint-placeholder-val="{{false}}"><div class="empty-state"><span class="empty-icon">${icon('lock')}</span><h3>Session not available</h3><p class="muted">{{P.sess.goneText}}</p><sc-for list="{{P.sess.forks}}" as="fk" hint-placeholder-count="0"><button type="button" class="btn" onClick="{{fk.on}}">Open {{fk.title}}</button></sc-for></div></sc-if>
</sc-if>`;
}

function projectStrip() {
  return `<div class="project-strip"><sc-if value="{{P.fresh.showPicker}}" hint-placeholder-val="{{true}}">
<label>${icon('folder')}<select class="select" aria-label="Project" value="{{P.fresh.project}}" onChange="{{P.fresh.pickProject}}">
<option value="" disabled>Choose a project</option>
<sc-for list="{{P.fresh.projects}}" as="project" hint-placeholder-count="2"><option value="{{project.id}}">{{project.name}}</option></sc-for>
<option value="{{P.fresh.noProject}}">No project</option>
</select></label></sc-if>

<sc-if value="{{P.fresh.selected}}" hint-placeholder-val="{{true}}">
<sc-if value="{{P.fresh.free}}" hint-placeholder-val="{{true}}">
<label title="Run on">${icon('monitor')}<select class="select" aria-label="Run on" value="{{P.fresh.worker}}" onChange="{{P.fresh.choose}}">
<sc-for list="{{P.fresh.targets}}" as="target" hint-placeholder-count="1"><option value="{{target.id}}">{{target.label}}</option></sc-for>
</select></label></sc-if>
<sc-if value="{{P.fresh.showFolders}}" hint-placeholder-val="{{false}}"><select class="select" aria-label="Working folder" value="{{P.fresh.folder}}" onChange="{{P.fresh.selectFolder}}"><option value="">No folder</option><sc-for list="{{P.fresh.folders}}" as="source" hint-placeholder-count="0"><option value="{{source.value}}">{{source.label}}</option></sc-for></select></sc-if>
<sc-if value="{{P.fresh.setup}}" hint-placeholder-val="{{false}}"><button class="btn" onClick="{{P.fresh.connect}}">Choose folder on worker…</button></sc-if>
</sc-if></div>`;
}

function welcome() {
  return `<div class="start-title">
<div class="proj-title"><span class="tile tile-lg">{{P.fresh.initial}}</span><div><h2>{{P.fresh.title}}</h2><p class="meta">{{P.fresh.summary}}</p></div></div>
<sc-if value="{{P.fresh.empty}}" hint-placeholder-val="{{false}}"><div class="row-actions"><button class="btn" onClick="{{P.fresh.add}}">Add project</button>
<sc-if value="{{P.fresh.unpicked}}" hint-placeholder-val="{{true}}"><button class="btn" onClick="{{P.fresh.direct}}">Start with no project</button></sc-if></div></sc-if>
<sc-if value="{{P.fresh.hasRecent}}" hint-placeholder-val="{{false}}">
<h3>Continue in {{P.fresh.projectName}}</h3>
<sc-for list="{{P.fresh.recent}}" as="rec" hint-placeholder-count="2"><button class="list-row list-btn" onClick="{{rec.on}}">${icon('bubble')}<span class="grow">{{rec.title}}</span><span class="meta">{{rec.when}}</span></button></sc-for>
</sc-if>
<sc-if value="{{P.fresh.hasTasks}}" hint-placeholder-val="{{false}}">
<h3>Start from a project task</h3>
<sc-for list="{{P.fresh.tasks}}" as="tk" hint-placeholder-count="2"><button class="list-row list-btn" onClick="{{tk.start}}">${icon('tasks')}<span class="grow">{{tk.title}}</span><span class="meta">{{tk.id}}</span></button></sc-for>
</sc-if></div>`;
}

export function fresh() {
  return `<sc-if value="{{P.r.newRoute}}" hint-placeholder-val="{{false}}">
<section class="pane pane-session pane-chat pane-full fresh-start" aria-label="New session">
${welcome()}
<sc-if value="{{P.fresh.unpicked}}" hint-placeholder-val="{{false}}"><sc-if value="{{P.fresh.showPicker}}" hint-placeholder-val="{{true}}">
<div class="composer choose-only">${projectStrip()}</div></sc-if></sc-if>
<sc-if value="{{P.fresh.selected}}" hint-placeholder-val="{{true}}">
${composer({ id: 'fresh', label: 'Prompt', value: 'P.fresh.prompt', input: 'P.fresh.input', key: 'P.fresh.key', send: 'P.fresh.start', cant: 'P.fresh.cant', placeholder: 'P.fresh.placeholder', off: 'false', strip: projectStrip() })}
</sc-if></section></sc-if>`;
}
