import { icon } from './icons.mjs';
import { thread, composer } from './parts.mjs';

export function session() {
  return `<sc-if value="{{P.r.session}}" hint-placeholder-val="{{false}}">
<sc-if value="{{P.sess.ok}}" hint-placeholder-val="{{true}}">
<section class="pane pane-chat pane-full pane-session" aria-label="Session">
<div class="sess-head">
<div class="grow"><sc-if value="{{P.sess.showMeta}}" hint-placeholder-val="{{false}}">{{P.sess.kind}} · {{P.sess.where}}<sc-if value="{{P.sess.hasRun}}" hint-placeholder-val="{{false}}"> · <span class="mono">{{P.sess.runId}}</span></sc-if></sc-if></div>
<sc-if value="{{P.sess.showMeta}}" hint-placeholder-val="{{false}}"><span class="{{P.sess.statusCls}}" role="status">{{P.sess.status}}</span></sc-if>
<sc-if value="{{P.sess.isShared}}" hint-placeholder-val="{{false}}"><span class="chip">${icon('eye', 'ic-s')}{{P.sess.sharedText}}</span><button type="button" class="btn" onClick="{{P.sess.revoke}}">Stop sharing</button></sc-if>
<sc-if value="{{P.sess.showShare}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.sess.share}}">${icon('share')}Share…</button></sc-if>
<sc-if value="{{P.sess.canFork}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-primary" onClick="{{P.sess.fork}}">${icon('branch')}Fork into my private session</button></sc-if>
</div>
<sc-if value="{{P.desktop.detail}}" hint-placeholder-val="{{false}}">
<aside class="session-detail"><h2>Session</h2><p>{{P.sess.title}} · {{P.sess.project}}</p><p>Activity · {{P.sess.status}}</p><p>{{P.sess.kind}} · {{P.sess.where}}</p><p>{{P.sess.provider}}</p></aside></sc-if>
<sc-if value="{{P.sess.readOnly}}" hint-placeholder-val="{{false}}"><p class="banner">${icon('eye')}<span>{{P.sess.viewerText}}</span></p></sc-if>
<sc-if value="{{P.sess.hasForks}}" hint-placeholder-val="{{false}}"><p class="banner banner-quiet">${icon('branch')}<span class="grow">You have a private fork of this session.</span><sc-for list="{{P.sess.forks}}" as="fk" hint-placeholder-count="1"><button type="button" class="btn btn-small" onClick="{{fk.on}}">Open {{fk.title}}</button></sc-for></p></sc-if>
<sc-if value="{{P.sess.unreachable}}" hint-placeholder-val="{{false}}"><div class="empty-state"><span class="empty-icon">${icon('offline')}</span><h3>Session unavailable</h3><p class="muted">{{P.sess.unreachableText}}</p></div></sc-if>
<sc-if value="{{P.sess.hasSteps}}" hint-placeholder-val="{{false}}"><ol class="steps" aria-label="Run progress"><sc-for list="{{P.sess.steps}}" as="st" hint-placeholder-count="3"><li class="{{st.cls}}"><span class="step-mark" aria-hidden="true"></span><span class="grow">{{st.label}}</span><span class="meta">{{st.state}}</span></li></sc-for></ol></sc-if>
<sc-if value="{{P.sess.reach}}" hint-placeholder-val="{{true}}">${thread('P.sess.messages', { label: 'Session transcript', busy: 'P.sess.busy', busyText: 'Working…' })}</sc-if>
<sc-if value="{{P.sess.composer}}" hint-placeholder-val="{{true}}">
${composer({ id: 'sess', label: 'Message this session', value: 'P.sess.draft', input: 'P.sess.input', key: 'P.sess.key', send: 'P.sess.send', cant: 'P.sess.cant', placeholder: 'P.sess.placeholder', off: 'P.sess.unreachable', foot: `${icon('plus')}<span class="dot"></span>{{P.sess.provider}}${icon('shield')} Interactive` })}
<div class="location-strip">${icon('monitor')}{{P.sess.location}} · <span class="mono">main</span></div>
</sc-if>
</section>
</sc-if>
<sc-if value="{{P.sess.gone}}" hint-placeholder-val="{{false}}"><div class="empty-state"><span class="empty-icon">${icon('lock')}</span><h3>Session not available</h3><p class="muted">{{P.sess.goneText}}</p><sc-for list="{{P.sess.forks}}" as="fk" hint-placeholder-count="0"><button type="button" class="btn" onClick="{{fk.on}}">Open {{fk.title}}</button></sc-for></div></sc-if>
</sc-if>`;
}

export function fresh() {
  return `<sc-if value="{{P.r.newRoute}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full fresh" aria-label="New session">
<h2 class="fresh-title">What should run, and where?</h2>
<div class="fresh-card">
<label class="sr" for="{{P.side}}-fresh">Prompt</label>
<textarea id="{{P.side}}-fresh" rows="3" placeholder="Describe the work" value="{{P.fresh.prompt}}" onChange="{{P.fresh.input}}" onKeyDown="{{P.fresh.key}}"></textarea>
<div class="chips"><sc-for list="{{P.fresh.chips}}" as="ch" hint-placeholder-count="2"><button type="button" class="chip-btn" onClick="{{ch.run}}">{{ch.label}}</button></sc-for></div>
</div>
<p class="field-label">Run on</p>
<div class="targets" role="group" aria-label="Run on">
<sc-for list="{{P.fresh.targets}}" as="tg" hint-placeholder-count="1">
<button type="button" class="{{tg.cls}}" aria-pressed="{{tg.sel}}" onClick="{{tg.pick}}" disabled="{{tg.disabled}}">${icon('server')}<span class="grow"><b>{{tg.label}}</b><small class="meta block">{{tg.hint}}</small></span></button>
</sc-for>
</div>
<sc-if value="{{P.fresh.noWorkers}}" hint-placeholder-val="{{true}}"><p class="hint">Only This Mac is available. <button type="button" class="link-btn" onClick="{{P.fresh.addWorker}}">Add a personal worker</button>, or ask a project owner to add a project worker.</p></sc-if>
<p class="field-label">How</p>
<div class="seg" role="group" aria-label="Session type">
<button type="button" class="seg-btn {{P.fresh.direct.cls}}" aria-pressed="{{P.fresh.direct.sel}}" onClick="{{P.fresh.direct.on}}">Chat directly</button>
<button type="button" class="seg-btn {{P.fresh.job.cls}}" aria-pressed="{{P.fresh.job.sel}}" onClick="{{P.fresh.job.on}}">Delegate a job</button>
</div>
<p class="muted">{{P.fresh.summary}}</p>
<div class="row-actions"><button type="button" class="btn btn-primary" onClick="{{P.fresh.start}}" disabled="{{P.fresh.cant}}">${icon('play')}Start</button></div>
</section>
</sc-if>`;
}
